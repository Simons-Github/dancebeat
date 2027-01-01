"""Rigs the coach model generated with Meshy and writes public/coach/coach.glb.

Source: an own Image-to-3D model from Meshy (paid plan), "Charakter-Augen-und-Brille-v3.glb",
sha256 3ade6de33ef4228d5fc9fab15915d70e8d31c0c1bd246297fa8cd5bf523554ec
It is not committed (40 MB). Run (Blender 5 or 4.4):
    blender --background --factory-startup -Y --python scripts/coach/blender/meshy.py -- \
        <source.glb> public/coach/coach.glb

The mesh stays in its A-pose. Each bone gets a bind matrix that carries it onto the app's
skeleton (BONE_LENGTHS, T-pose), so the skin is only deformed once. The joint places below were
measured on the source model; they do not fit another one.
"""

import math
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
from lib import Mesh, smoothstep, unit, write_glb  # noqa: E402

SOURCE, OUT = sys.argv[sys.argv.index("--") + 1 :][:2]

# ------------------------------------------------------------ app skeleton (src/lib/coach3d/rig)

M = 0.5 / 0.22  # BONE_LENGTHS are scaled so that the torso is 0.5 m.
SHOULDER_X = 0.16 * M / 2
HIP_X = 0.1 * M / 2
ARM = FORE = 0.13 * M
THIGH = SHIN = 0.17 * M
CHEST_Y = 0.5
ANKLE_Y = -THIGH - SHIN
FLOOR_Y = ANKLE_Y - 0.085  # ANKLE_HEIGHT_M
SIDES = (("left", 1), ("right", -1))
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")

# ------------------------------------------------------------ joints of the source model


def at(x, y, z=0.0):
    return np.array([x, y, z], float)


DEPTH = -0.04  # Middle of the body from front to back.
SHOULDER = at(0.165, 0.44, -0.045)
ELBOW = at(0.285, 0.235, -0.045)
WRIST = at(0.405, 0.012, -0.02)
HIP = at(0.095, 0.0, DEPTH)
KNEE = at(0.135, -0.43, DEPTH)
ANKLE = at(0.155, -0.866, DEPTH)
# Left hand: knuckle and tip of each finger.
FINGER = {
    "Thumb": (at(0.405, -0.012, 0.035), at(0.416, -0.088, 0.086)),
    "Index": (at(0.462, -0.062, 0.047), at(0.497, -0.128, 0.064)),
    "Middle": (at(0.452, -0.070, 0.023), at(0.481, -0.153, 0.033)),
    "Ring": (at(0.441, -0.070, 0.002), at(0.463, -0.145, 0.007)),
    "Pinky": (at(0.428, -0.062, -0.018), at(0.444, -0.125, -0.008)),
}
JOINT_AT = (0.0, 0.42, 0.72)  # Along the finger.

# Trunk: the same stretch for pelvis, spine, chest and shoulders keeps them in one piece.
TRUNK = np.diag([1.08, CHEST_Y / 0.435, 1.0])
TRUNK_C = at(0, 0, DEPTH)


def mirrored(p, s):
    return p * at(s, 1, 1)


def turn(a, b):
    """Shortest rotation that takes the direction of `a` to that of `b`."""
    a, b = unit(a), unit(b)
    v, c = np.cross(a, b), float(a @ b)
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def segment(a, b, direction, length):
    """Turns the bone from `a` to `b` into `direction` and stretches it to `length`."""
    d = unit(b - a)
    stretch = np.eye(3) + (length / np.linalg.norm(b - a) - 1) * np.outer(d, d)
    return turn(d, direction) @ stretch


BIND = {}  # bone -> (matrix, joint on the source, joint in the app)


def bone(name, matrix, source, target):
    BIND[name] = (matrix, np.asarray(source, float), np.asarray(target, float))


def child(name, parent, source):
    """A joint that sits where its parent carries it."""
    matrix, a, b = BIND[parent]
    bone(name, matrix, source, b + matrix @ (source - a))


def trunk(name, target):
    bone(name, TRUNK, np.linalg.solve(TRUNK, target) + TRUNK_C, target)


trunk("pelvis", at(0, 0, 0))
trunk("spine", at(0, CHEST_Y * 0.45, 0))
trunk("chest", at(0, CHEST_Y, 0))
bone("head", np.eye(3), at(0, 0.50, DEPTH), at(0, CHEST_Y + 0.07, 0))
bone("neck", np.eye(3), at(0, 0.445, DEPTH), at(0, 0.515, 0))
for side, s in SIDES:
    S, E, W = (mirrored(p, s) for p in (SHOULDER, ELBOW, WRIST))
    out = at(s, 0, 0)
    trunk(f"{side}Shoulder", at(s * 0.05, CHEST_Y, 0))
    bone(f"{side}UpperArm", segment(S, E, out, ARM), S, at(s * SHOULDER_X, CHEST_Y, 0))
    child(f"{side}UpperArmTwist", f"{side}UpperArm", (S + E) / 2)
    bone(f"{side}Forearm", segment(E, W, out, FORE), E, at(s * (SHOULDER_X + ARM), CHEST_Y, 0))
    child(f"{side}ForearmTwist", f"{side}Forearm", (E + W) / 2)
    bone(f"{side}Hand", turn(W - E, out), W, at(s * (SHOULDER_X + ARM + FORE), CHEST_Y, 0))
    for finger, (knuckle, tip) in FINGER.items():
        for n, t in enumerate(JOINT_AT):
            child(f"{side}{finger}{n + 1}", f"{side}Hand", mirrored(knuckle + (tip - knuckle) * t, s))
    hip, knee, ankle = (mirrored(p, s) for p in (HIP, KNEE, ANKLE))
    down = at(0, -1, 0)
    bone(f"{side}Thigh", segment(hip, knee, down, THIGH), hip, at(s * HIP_X, 0, 0))
    bone(f"{side}Shin", segment(knee, ankle, down, SHIN), knee, at(s * HIP_X, -THIGH, 0))
    bone(f"{side}Foot", np.eye(3), ankle, at(s * HIP_X, ANKLE_Y, 0))
    child(f"{side}Toe", f"{side}Foot", ankle + at(s * 0.005, -0.04, 0.13))
    child(f"{side}Bun", "head", at(s * 0.125, 0.84, -0.06))
    child(f"{side}Strand", "head", at(s * 0.105, 0.76, 0.03))

# ------------------------------------------------------------ weights


def blend(*pairs):
    out = {}
    for name, w in pairs:
        if w > 1e-3:
            out[name] = out.get(name, 0.0) + float(w)
    return out or {"pelvis": 1.0}


def mix(a, b, t):
    """`a` giving way to `b`."""
    return blend(*[(k, v * (1 - t)) for k, v in a.items()], *[(k, v * t) for k, v in b.items()])


def w_trunk(p):
    x, y, _ = TRUNK @ (p - TRUNK_C)
    side = "left" if x > 0 else "right"
    a, b = smoothstep(0.02, 0.22, y), smoothstep(0.2, 0.42, y)
    chest = a * b
    clav = chest * smoothstep(0.08, 0.17, abs(x)) * smoothstep(0.36, 0.48, y)
    return blend(
        ("pelvis", 1 - a),
        ("spine", a * (1 - b)),
        ("chest", chest - clav),
        (f"{side}Shoulder", clav),
    )


def w_leg(p):
    x, y, z = p
    side = "left" if x > 0 else "right"
    hip = smoothstep(0.04, -0.27, y)
    # Near the middle the seat stays with the pelvis, so the crotch stretches.
    hip *= 0.5 + 0.5 * smoothstep(0.0, 0.11, abs(x))
    knee = smoothstep(KNEE[1] + 0.09, KNEE[1] - 0.09, y)
    foot = smoothstep(-0.815, -0.855, y)
    toe = smoothstep(0.06, 0.12, z - DEPTH)
    return blend(
        ("pelvis", (1 - hip) * (1 - knee)),
        (f"{side}Thigh", hip * (1 - knee)),
        (f"{side}Shin", knee * (1 - foot)),
        (f"{side}Foot", knee * foot * (1 - toe)),
        (f"{side}Toe", knee * foot * toe),
    )


def w_body(p):
    """Trunk, neck and head."""
    x, y, z = p
    if y < 0.02:
        return w_leg(p)
    if y > 0.615 or (y > 0.57 and abs(x) < 0.085 and z > -0.11):
        side = "left" if x > 0 else "right"
        bun = smoothstep(0.105, 0.07, np.linalg.norm(p - mirrored(at(0.145, 0.845, -0.07), 1 if x > 0 else -1)))
        return blend((f"{side}Bun", bun), ("head", 1 - bun))
    base = w_trunk(p)
    if y < 0.47:
        return base
    radius = math.hypot(x, z - DEPTH)
    throat = smoothstep(0.085, 0.06, radius)
    neck = smoothstep(0.48, 0.535, y)
    head = smoothstep(0.545, 0.6, y)
    skin = mix(base, blend(("neck", 1 - head), ("head", head)), neck)
    collar = mix(base, {"neck": 1.0}, 0.3 * smoothstep(0.54, 0.61, y))
    return mix(collar, skin, throat)


def arm_edge(y):
    """Distance from the middle beyond which a vertex at height `y` belongs to the arm."""
    return float(np.interp(y, [-0.1, 0.0, 0.1, 0.2, 0.3, 0.36, 0.45, 0.53, 0.6], [0.375, 0.325, 0.255, 0.205, 0.183, 0.175, 0.15, 0.135, 0.18]))


def w_arm(p, side, s):
    S, E, W = (mirrored(q, s) for q in (SHOULDER, ELBOW, WRIST))
    upper_axis, fore_axis = unit(E - S), unit(W - E)
    along_upper = float((p - S) @ upper_axis) / np.linalg.norm(E - S)
    along_fore = float((p - E) @ fore_axis) / np.linalg.norm(W - E)
    into = smoothstep(-0.2, 0.3, along_upper)
    elbow = smoothstep(-0.045, 0.045, float((p - E) @ unit(upper_axis + fore_axis)))
    wrist = smoothstep(-0.02, 0.025, float((p - W) @ fore_axis))
    twist_u = smoothstep(0.15, 0.8, along_upper)
    twist_f = smoothstep(0.15, 0.85, along_fore)
    upper = into * (1 - elbow)
    fore = into * elbow * (1 - wrist)
    out = blend(
        ("chest", (1 - into) * 0.4),
        (f"{side}Shoulder", (1 - into) * 0.6),
        (f"{side}UpperArm", upper * (1 - twist_u)),
        (f"{side}UpperArmTwist", upper * twist_u),
        (f"{side}Forearm", fore * (1 - twist_f)),
        (f"{side}ForearmTwist", fore * twist_f),
        (f"{side}Hand", into * elbow * wrist),
    )
    if wrist < 0.5 or float((p - W) @ fore_axis) < 0.01:
        return out
    # Fingers: the nearest one, from its knuckle outward.
    best = None
    for finger, (knuckle, tip) in FINGER.items():
        a, b = mirrored(knuckle, s), mirrored(tip, s)
        t = float((p - a) @ (b - a) / ((b - a) @ (b - a)))
        d = np.linalg.norm(p - (a + (b - a) * min(max(t, 0.0), 1.0)))
        if best is None or d < best[0]:
            best = (d, t, finger)
    d, t, finger = best
    near = smoothstep(0.03, 0.018, d) * smoothstep(-0.12, 0.15, t)
    second = smoothstep(JOINT_AT[1] - 0.1, JOINT_AT[1] + 0.1, t)
    third = smoothstep(JOINT_AT[2] - 0.1, JOINT_AT[2] + 0.1, t)
    parts = blend(
        (f"{side}{finger}1", 1 - second),
        (f"{side}{finger}2", second * (1 - third)),
        (f"{side}{finger}3", third),
    )
    return mix(out, parts, float(near))


ARM_SHARE = {}  # welded place -> how much of it belongs to the arm


def place(p):
    return tuple(np.round(p, 5))


def seed(p):
    """1: surely sleeve or hand. 0: surely not. None: the surface around it decides."""
    x, y, _ = p
    d = abs(x)
    if y < -0.2 or y > 0.6 or d < 0.12 or d < arm_edge(y) - 0.045:
        return 0.0
    S, E, W = (mirrored(q, 1 if x > 0 else -1) for q in (SHOULDER, ELBOW, WRIST))
    tip = W + unit(W - E) * 0.17
    reach = []
    for a, b in ((S, E), (E, W), (W, tip)):
        t = min(max(float((p - a) @ (b - a) / ((b - a) @ (b - a))), 0.0), 1.0)
        reach.append(np.linalg.norm(p - (a + (b - a) * t)))
    along = float((p - S) @ unit(E - S))
    if d > arm_edge(y) + 0.02 and along > 0.09 and min(reach) < 0.11:
        return 1.0
    return None


def spread(points, triangles):
    """
    Lets the arm share flow along the surface from the sure places, so that a sleeve stays one
    piece and does not pull on the jacket beside it.
    """
    keys, inverse = np.unique(np.round(points, 5), axis=0, return_inverse=True)
    inverse = inverse.reshape(-1)
    t = inverse[triangles]
    edges = np.unique(np.sort(np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1), axis=0)
    i = np.concatenate([edges[:, 0], edges[:, 1]])
    j = np.concatenate([edges[:, 1], edges[:, 0]])
    sure = [seed(p) for p in keys]
    fixed = np.array([v is not None for v in sure])
    value = np.array([0.5 if v is None else v for v in sure])
    count = np.maximum(np.bincount(i, minlength=len(keys)), 1)
    for _ in range(1500):
        mean = np.bincount(i, weights=value[j], minlength=len(keys)) / count
        value = np.where(fixed, value, mean)
    # Sharpen: a joint needs a short change-over, not a gradient over the whole flank.
    value = smoothstep(0.2, 0.8, value)
    ARM_SHARE.update({place(k): float(v) for k, v in zip(keys, value)})


STRANDS = set()  # welded places of the two locks of hair beside the face


def find_strands(points, triangles, colors):
    """
    The locks in front of the ears: dark or violet surface, followed from its middle down to the
    tip. `colors`: one per triangle, from the picture.
    """
    keys, inverse = np.unique(np.round(points, 5), axis=0, return_inverse=True)
    t = inverse.reshape(-1)[triangles]
    hair = (colors.max(1) < 0.62) | (colors[:, 2] > colors[:, 0] * 1.1)
    total, hits = np.zeros(len(keys)), np.zeros(len(keys))
    near = [set() for _ in keys]
    for k in range(3):
        np.add.at(total, t[:, k], 1)
        np.add.at(hits, t[:, k], hair)
    for a, b, c in t:
        near[a] |= {b, c}
        near[b] |= {a, c}
        near[c] |= {a, b}
    x, y, z = np.abs(keys[:, 0]), keys[:, 1], keys[:, 2]
    # Below 0.69 only: higher up the frame of the glasses runs through the same place.
    may = (hits > 0.6 * total) & (x > 0.06) & (x < 0.118) & (y > 0.55) & (y < 0.69) & (z > -0.005) & (z < 0.045)
    stack = [i for i in np.nonzero(may)[0] if 0.62 < y[i] < 0.67 and x[i] > 0.083]
    found = set(stack)
    while stack:
        for j in near[stack.pop()]:
            if may[j] and j not in found:
                found.add(j)
                stack.append(j)
    STRANDS.update(place(keys[i]) for i in found)
    print("COACH strand vertices", len(found))


def triangle_colors(data):
    image = bpy.data.images["Image_0"]
    w, h = image.size
    pixels = np.array(image.pixels[:], np.float32).reshape(h, w, 4)
    uv = data.uv_layers.active.data
    middle = np.array([np.mean([uv[i].uv for i in t.loops], 0) for t in data.loop_triangles])
    return pixels[(middle[:, 1] * (h - 1)).astype(int) % h, (middle[:, 0] * (w - 1)).astype(int) % w, :3]


def weigh(p):
    x, y, _ = p
    side, s = ("left", 1) if x > 0 else ("right", -1)
    if place(p) in STRANDS:
        loose = smoothstep(0.69, 0.61, y)
        return blend((f"{side}Strand", loose), ("head", 1 - loose))
    arm = ARM_SHARE.get(place(p), 0.0)
    if arm <= 0.001:
        return w_body(p)
    if arm >= 0.999:
        return w_arm(p, side, s)
    return mix(w_body(p), w_arm(p, side, s), arm)


def weights(points):
    return [weigh(p) for p in points]


# ------------------------------------------------------------ source mesh

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=SOURCE)

MATERIALS = {
    "Material_0": "figure",
    "Fassung · violetter Innenrand": "rim",
    "Glas · leicht violett getönt": "lens",
    "Augenweiß und Originaliris": "eye",
    "Augapfel · Innenseite": "eyeBack",
}

meshes = []
for o in [o for o in bpy.data.objects if o.type == "MESH"]:
    data = o.data
    data.calc_loop_triangles()
    # float64 throughout: ARM_SHARE finds vertices by their rounded place.
    world = np.array([o.matrix_world @ v.co for v in data.vertices], float)
    # Blender (z up, looking at -y) to the app (y up, looking at +z).
    points = np.stack([world[:, 0], world[:, 2], -world[:, 1]], 1)
    uv_layer = data.uv_layers.active.data if data.uv_layers else None
    groups = {}
    for tri in data.loop_triangles:
        share = [ARM_SHARE.get(place(points[v]), 0.0) for v in tri.vertices]
        # A few triangles join sleeve and jacket below the armpit; they would stretch into a
        # sheet when the arm goes up.
        if max(share) - min(share) > 0.5 and points[list(tri.vertices), 1].mean() < 0.4:
            continue
        name = MATERIALS[data.materials[tri.material_index].name]
        groups.setdefault(name, []).append(tri)
    # Normals are smooth over the whole object, across UV seams and materials.
    whole = Mesh("all", points, [list(t.vertices) for t in data.loop_triangles])
    normals = whole.normals()
    if o.name.startswith("Figur"):
        spread(points, whole.triangles())
        find_strands(points, np.array([t.vertices for t in data.loop_triangles]), triangle_colors(data))
    for name, tris in groups.items():
        textured = name in ("figure", "eye")
        index, verts, uvs, faces = {}, [], [], []
        for tri in tris:
            face = []
            for v, loop in zip(tri.vertices, tri.loops):
                uv = tuple(uv_layer[loop].uv) if textured else (0.0, 0.0)
                key = (v, round(uv[0], 5), round(uv[1], 5))
                if key not in index:
                    index[key] = len(verts)
                    verts.append(v)
                    uvs.append((uv[0], 1 - uv[1]))
                face.append(index[key])
            faces.append(face)
        mesh = Mesh(name, points[verts], faces, weights)
        mesh.fixed_normals = normals[verts]
        if textured:
            mesh.uv = np.clip(np.array(uvs), 0, 1)
        meshes.append(mesh)

# ------------------------------------------------------------ textures

# name in the GLB, image of the source, size, WebP quality
TEXTURES = (("color", "Image_0", 2048, 72), ("normal", "Image_1", 1024, 70), ("orm", "Image_2", 512, 80))

images = []
with tempfile.TemporaryDirectory() as folder:
    for name, source, size, quality in TEXTURES:
        image = bpy.data.images[source]
        image.scale(size, size)
        image.file_format = "WEBP"
        path = str(Path(folder) / f"{name}.webp")
        image.save(filepath=path, quality=quality)
        images.append((name, "image/webp", Path(path).read_bytes()))
        print(f"COACH texture {name}: {len(images[-1][2]) / 1024:.0f} KiB")

# ------------------------------------------------------------ write

joints, inverses = [], []
for name, (matrix, source, target) in BIND.items():
    joints.append((name, tuple(target)))
    inverse = np.eye(4)
    inverse[:3, :3] = matrix
    inverse[:3, 3] = -matrix @ source
    inverses.append(inverse)

Path(OUT).parent.mkdir(parents=True, exist_ok=True)
tris, verts, size = write_glb(OUT, joints, meshes, {}, inverses=inverses, images=images)
print(f"COACH {OUT}: {tris} triangles, {verts} vertices, {len(joints)} joints, {size / 1024:.0f} KiB")
