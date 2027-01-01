"""Geometry, skinning and GLB helpers for meshy.py and build.py (run inside Blender's Python).

World system as in the app: x toward the dancer's left, y up, z toward the viewer; metres,
origin at the pelvis.
"""

import json
import math
import struct

import numpy as np


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def unit(v):
    v = np.asarray(v, float)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


# ---------------------------------------------------------------- meshes


class Mesh:
    """Vertices, quads/triangles and one material."""

    def __init__(self, material, verts, faces, weights=None):
        self.material = material
        self.v = np.asarray(verts, float).reshape(-1, 3)
        self.f = [list(f) for f in faces]
        self.weights = weights  # function(verts) -> list of {bone: weight}

    def flipped(self):
        self.f = [f[::-1] for f in self.f]
        return self

    def moved(self, offset):
        self.v = self.v + np.asarray(offset, float)
        return self

    def triangles(self):
        out = []
        for f in self.f:
            for k in range(1, len(f) - 1):
                tri = (f[0], f[k], f[k + 1])
                if len(set(tri)) == 3:
                    out.append(tri)
        return np.array(out, dtype=np.uint32).reshape(-1, 3)

    def normals(self):
        if getattr(self, "fixed_normals", None) is not None:
            return self.fixed_normals
        n = np.zeros_like(self.v)
        t = self.triangles()
        if len(t):
            a, b, c = (self.v[t[:, i]] for i in range(3))
            fn = np.cross(b - a, c - a)
            # Vertices at the same place (seams, poles) share one normal.
            _, key = np.unique(np.round(self.v, 5), axis=0, return_inverse=True)
            acc = np.zeros((key.max() + 1, 3))
            for i in range(3):
                np.add.at(acc, key[t[:, i]], fn)
            n = acc[key]
        length = np.linalg.norm(n, axis=1, keepdims=True)
        return np.where(length > 1e-12, n / np.maximum(length, 1e-12), [0.0, 1.0, 0.0])


def loft(material, rings, closed=True, weights=None, outward=None):
    """Connects rings of equal size. Faces point away from `outward` points (one per ring)."""
    rings = [np.asarray(r, float) for r in rings]
    m = len(rings[0])
    verts = np.vstack(rings)
    faces = []
    for i in range(len(rings) - 1):
        for j in range(m if closed else m - 1):
            k = (j + 1) % m
            faces.append([i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j])
    mesh = Mesh(material, verts, faces, weights)
    centres = outward if outward is not None else [r.mean(0) for r in rings]
    score = 0.0
    for idx, f in enumerate(faces):
        p = verts[f]
        n = np.cross(p[2] - p[0], p[3] - p[1])
        i = f[0] // m
        score += float(np.dot(n, p.mean(0) - (centres[i] + centres[i + 1]) / 2))
    return mesh.flipped() if score < 0 else mesh


def tube(material, path, radii, sides=10, weights=None, cap=True, squash=1.0, up=(0, 0, 1)):
    """A round tube along `path`; `radii` per point, ends closed to a point if `cap`."""
    path = np.asarray(path, float)
    radii = np.broadcast_to(np.asarray(radii, float), (len(path),))
    rings = []
    ref = unit(up)
    for i, c in enumerate(path):
        d = unit(path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)])
        u = np.cross(ref, d)
        if np.linalg.norm(u) < 1e-4:
            u = np.cross([1.0, 0.0, 0.0], d)
        u = unit(u)
        v = np.cross(d, u)
        ref = unit(v)
        a = np.linspace(0, 2 * math.pi, sides, endpoint=False)
        rings.append(c + radii[i] * (np.outer(np.cos(a), u) + np.outer(np.sin(a), v) * squash))
    centres = list(path)
    if cap:
        first = unit(path[0] - path[1]) * radii[0] * 0.6
        last = unit(path[-1] - path[-2]) * radii[-1] * 0.6
        rings = [np.tile(path[0] + first, (sides, 1))] + rings + [np.tile(path[-1] + last, (sides, 1))]
        centres = [path[0]] + centres + [path[-1]]
    return loft(material, rings, True, weights, centres)


def ellipsoid(material, centre, radii, seg=16, rings=10, weights=None, bump=None, axes=None):
    centre = np.asarray(centre, float)
    axes = np.eye(3) if axes is None else np.asarray(axes, float)
    out = []
    for i in range(rings + 1):
        phi = math.pi * i / rings
        ring = []
        for j in range(seg):
            th = 2 * math.pi * j / seg
            d = np.array([math.sin(phi) * math.sin(th), math.cos(phi), math.sin(phi) * math.cos(th)])
            k = bump(th, phi) if bump else 1.0
            ring.append(centre + (d * np.asarray(radii) * k) @ axes)
        out.append(ring)
    return loft(material, out, True, weights, [centre] * (rings + 1))


def flat_shape(material, outline, origin, right, up, depth, weights=None, bevel=0.75):
    """A small extruded badge: `outline` in 2D, laid out in the plane (right, up)."""
    right, up = unit(right), unit(up)
    normal = unit(np.cross(right, up))
    origin = np.asarray(origin, float)
    pts = np.asarray(outline, float)

    def ring(scale, z):
        return [origin + right * x * scale + up * y * scale + normal * z for x, y in pts]

    n = len(pts)
    rings = [
        [origin] * n,
        ring(bevel, 0.0),
        ring(1.0, depth * 0.35),
        ring(bevel, depth),
        [origin + normal * depth] * n,
    ]
    centre = origin + normal * depth / 2
    return loft(material, rings, True, weights, [centre] * 5)


def star(points, outer, inner):
    out = []
    for i in range(points * 2):
        r = inner if i % 2 else outer
        a = math.pi / 2 + i * math.pi / points
        out.append((math.cos(a) * r, math.sin(a) * r))
    return out


def catmull(points, steps):
    """Smooth path through `points`."""
    p = [np.asarray(q, float) for q in points]
    p = [2 * p[0] - p[1]] + p + [2 * p[-1] - p[-2]]
    out = []
    for i in range(1, len(p) - 2):
        for s in range(steps):
            t = s / steps
            a, b, c, d = p[i - 1], p[i], p[i + 1], p[i + 2]
            out.append(
                0.5
                * (
                    2 * b
                    + (c - a) * t
                    + (2 * a - 5 * b + 4 * c - d) * t * t
                    + (3 * b - a - 3 * c + d) * t**3
                )
            )
    out.append(p[-2])
    return np.array(out)


# ---------------------------------------------------------------- GLB


def write_glb(path, joints, meshes, materials, inverses=None, images=()):
    """`joints`: [(name, rest position)]. `meshes`: Mesh with `weights` (and `uv` if textured). One
    primitive per material. `inverses`: bind matrices (4x4) if the mesh is not in the joints' rest
    pose. `images`: (name, mime type, bytes), kept in the file without a glTF texture, so that the
    app loads them itself."""
    index = {name: i for i, (name, _) in enumerate(joints)}
    blob = bytearray()
    views, accessors = [], []

    def add(data, target, ctype, atype, normalized=False, stride=None, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        raw = data.tobytes()
        view = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(raw)}
        if target:
            view["target"] = target
        if stride:
            view["byteStride"] = stride
        blob.extend(raw)
        views.append(view)
        acc = {
            "bufferView": len(views) - 1,
            "componentType": ctype,
            "count": len(data),
            "type": atype,
        }
        if normalized:
            acc["normalized"] = True
        if minmax:
            acc["min"] = [float(x) for x in data.min(0)]
            acc["max"] = [float(x) for x in data.max(0)]
        accessors.append(acc)
        return len(accessors) - 1

    groups = {}
    for mesh in meshes:
        groups.setdefault(mesh.material, []).append(mesh)
    primitives, gltf_materials = [], []
    triangles = vertices = 0
    for name in sorted(groups):
        pos, nrm, ji, jw, tri, uvs, morphs = [], [], [], [], [], [], []
        base = 0
        for mesh in groups[name]:
            t = mesh.triangles()
            if not len(t):
                continue
            used = np.unique(t)
            remap = np.full(len(mesh.v), -1)
            remap[used] = np.arange(len(used))
            normals = mesh.normals()[used]
            weights = mesh.weights(mesh.v[used])
            pos.append(mesh.v[used])
            nrm.append(normals)
            if getattr(mesh, "uv", None) is not None:
                uvs.append(mesh.uv[used])
            if getattr(mesh, "morph", None) is not None:
                morphs.append(mesh.morph[used])
            for w in weights:
                best = sorted(w.items(), key=lambda kv: -kv[1])[:4]
                total = sum(v for _, v in best)
                q = [int(round(v / total * 255)) for _, v in best]
                q[0] += 255 - sum(q)
                ji.append([index[b] for b, _ in best] + [0] * (4 - len(best)))
                jw.append(q + [0] * (4 - len(best)))
            tri.append(remap[t] + base)
            base += len(used)
        if not pos:
            continue
        pos = np.vstack(pos).astype(np.float32)
        n8 = np.zeros((len(pos), 4), np.int8)
        n8[:, :3] = np.round(np.vstack(nrm) * 127).astype(np.int8)
        tri = np.vstack(tri)
        triangles += len(tri)
        vertices += len(pos)
        short = len(pos) < 65535
        attributes = {
            "POSITION": add(pos, 34962, 5126, "VEC3", minmax=True),
            "NORMAL": add(n8, 34962, 5120, "VEC3", normalized=True, stride=4),
            "JOINTS_0": add(np.array(ji, np.uint8), 34962, 5121, "VEC4"),
            "WEIGHTS_0": add(np.array(jw, np.uint8), 34962, 5121, "VEC4", normalized=True),
        }
        if uvs:
            uv16 = np.round(np.vstack(uvs) * 65535).astype(np.uint16)
            attributes["TEXCOORD_0"] = add(uv16, 34962, 5123, "VEC2", normalized=True)
        targets = []
        if morphs:
            delta = np.vstack(morphs).astype(np.float32)
            targets = [{"POSITION": add(delta, 34962, 5126, "VEC3", minmax=True)}]
        indices = add(
            tri.reshape(-1).astype(np.uint16 if short else np.uint32),
            34963,
            5123 if short else 5125,
            "SCALAR",
        )
        color = materials.get(name, (0.8, 0.8, 0.8))
        gltf_materials.append(
            {"name": name, "pbrMetallicRoughness": {"baseColorFactor": [*color, 1]}}
        )
        primitives.append(
            {"attributes": attributes, "indices": indices, "material": len(gltf_materials) - 1}
        )
        if targets:
            primitives[-1]["targets"] = targets

    if inverses is None:
        inverses = [np.eye(4) for _ in joints]
        for m, (_, p) in zip(inverses, joints):
            m[:3, 3] = [-x for x in p]
    # glTF stores matrices column by column.
    inverse = np.array([np.asarray(m).T.reshape(16) for m in inverses], np.float32)
    inverse_acc = add(inverse, None, 5126, "MAT4")
    # Joints are flat siblings without rotation: the app computes world transforms itself.
    nodes = [{"name": n, "translation": [float(x) for x in p]} for n, p in joints]
    nodes.append({"name": "coach", "mesh": 0, "skin": 0})
    gltf = {
        "asset": {"version": "2.0", "generator": "DanceBeat scripts/coach/blender"},
        "extensionsUsed": ["KHR_mesh_quantization"],
        "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": [{"primitives": primitives}],
        "skins": [{"joints": list(range(len(joints))), "inverseBindMatrices": inverse_acc}],
        "materials": gltf_materials,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    for name, mime, data in images:
        while len(blob) % 4:
            blob.append(0)
        views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)})
        blob.extend(data)
        gltf.setdefault("images", []).append({"name": name, "mimeType": mime, "bufferView": len(views) - 1})
    while len(blob) % 4:
        blob.append(0)
    gltf["buffers"][0]["byteLength"] = len(blob)
    text = json.dumps(gltf, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    size = 12 + 8 + len(text) + 8 + len(blob)
    with open(path, "wb") as out:
        out.write(struct.pack("<III", 0x46546C67, 2, size))
        out.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        out.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
    return triangles, vertices, size
