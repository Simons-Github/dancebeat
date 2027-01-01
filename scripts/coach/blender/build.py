"""No longer used: public/coach/coach.glb now comes from meshy.py.

Builds the earlier coach, modelled in code.

Base: "Human Base Meshes" v1.4.1 by Blender Studio (CC0), mesh GEO-body_female_stylized.
    https://download.blender.org/demo/asset-bundles/human-base-meshes/human-base-meshes-bundle-v1.4.1.zip
    sha256 811f43accbb31a88266d932f8f5563b2d13586fca0ba2693aad1f5fe582b3515
The bundle is not committed. Run (Blender 4.4):
    blender --background --factory-startup -Y <unzipped>/human_base_meshes_bundle.blend \
        --python scripts/coach/blender/build.py -- public/coach/coach.glb

The script reshapes the base body to the app's skeleton (BONE_LENGTHS), sets the skin weights,
and builds clothes, hair and accessories in code.
"""

import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).parent))
from lib import (  # noqa: E402
    Mesh,
    catmull,
    ellipsoid,
    flat_shape,
    loft,
    smoothstep,
    star,
    tube,
    unit,
    write_glb,
)

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "public/coach/coach.glb"

# ------------------------------------------------------------ skeleton (src/lib/coach3d/rig)

M = 0.5 / 0.22  # BONE_LENGTHS are scaled so that the torso is 0.5 m.
SHOULDER_X = 0.16 * M / 2
HIP_X = 0.1 * M / 2
ARM = FORE = 0.13 * M
THIGH = SHIN = 0.17 * M
CHEST_Y = 0.5
ELBOW_X = SHOULDER_X + ARM
WRIST_X = ELBOW_X + FORE
ANKLE_Y = -THIGH - SHIN
FLOOR_Y = ANKLE_Y - 0.085  # ANKLE_HEIGHT_M
SIDES = (("left", 1), ("right", -1))
FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")

# ------------------------------------------------------------ base body

body = bpy.data.objects["GEO-body_female_stylized"]
me = body.data
face_sets = np.array([a.value for a in me.attributes[".sculpt_face_set"].data])
co = np.array([v.co for v in me.vertices], float)
# Blender (z up, looking at -y) to the app (y up, looking at +z).
base = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1)
faces = [list(p.vertices) for p in me.polygons]


def app(x, height, front):
    """A point measured on the base mesh: x, height, distance to the front (Blender -y)."""
    return np.array([x, height, front], float)


# Joints of the base mesh (left side), read from the borders of its face sets.
B_HIP = 0.84
B_SHOULDER = app(0.128, 1.232, -0.015)
B_ELBOW = app(0.237, 1.061, -0.018)
B_WRIST = app(0.328, 0.89, 0.017)
B_HEAD = app(0.0, 1.335, 0.005)
HEAD_PIVOT = np.array([0.0, 0.57, 0.0])
HEAD_K = 1.3
HAND_K = 1.2
TORSO_K = np.array([1.24, (CHEST_Y - 0.0) / (1.235 - B_HIP), 1.16])


def torso_map(p):
    return np.stack(
        [p[..., 0] * TORSO_K[0], (p[..., 1] - B_HIP) * TORSO_K[1], p[..., 2] * TORSO_K[2]], -1
    )


def head_map(p):
    return HEAD_PIVOT + (p - B_HEAD) * HEAD_K


def rotation_between(a, b):
    a, b = unit(a), unit(b)
    v = np.cross(a, b)
    c = float(np.dot(a, b))
    k = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def arm_maps(s):
    """Upper arm, forearm and hand of one side: A-pose of the base to the T-pose of the rig."""
    flip = np.array([s, 1, 1])
    a, b, c = B_SHOULDER * flip, B_ELBOW * flip, B_WRIST * flip
    axis = np.array([s, 0.0, 0.0])

    def segment(start, end, target, length, girth):
        u = unit(end - start)
        turn = rotation_between(u, axis)
        k = length / np.linalg.norm(end - start)

        def fn(p):
            d = p - start
            along = d @ u
            across = d - np.outer(along, u)
            return target + (np.outer(along, u) * k + across * girth) @ turn.T

        return fn

    upper = segment(a, b, np.array([s * SHOULDER_X, CHEST_Y, 0]), ARM, 1.18)
    fore = segment(b, c, np.array([s * ELBOW_X, CHEST_Y, 0]), FORE, 1.15)
    turn = rotation_between(c - b, axis)

    def hand(p):
        return np.array([s * WRIST_X, CHEST_Y, 0]) + (p - c) * HAND_K @ turn.T

    return upper, fore, hand


vert_sets = [set() for _ in range(len(base))]
for f, s in zip(faces, face_sets):
    for v in f:
        vert_sets[v].add(int(s))

ARM_SETS = {260, 263, 262, 273, 359, 272, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283, 284, 285, 286}
HAND_SETS = ARM_SETS - {260, 263, 262}
HEAD_SETS = {6, 27, 28, 29, 37, 44, 45, 46, 47, 48, 49}
TORSO_SETS = {256, 258, 259, 260}


def warp():
    out = torso_map(base)
    # Head and neck, blending into the torso.
    head = head_map(base)
    w = smoothstep(1.24, 1.335, base[:, 1])
    is_head = np.array([bool(vert_sets[i] & (HEAD_SETS | {259, 260})) for i in range(len(base))])
    w = np.where(is_head & (np.abs(base[:, 0]) < 0.16), w, 0.0)
    out = out + (head - out) * w[:, None]
    for _, s in SIDES:
        flip = np.array([s, 1, 1])
        a, b, c = B_SHOULDER * flip, B_ELBOW * flip, B_WRIST * flip
        ids = np.array(
            [i for i in range(len(base)) if vert_sets[i] & ARM_SETS and base[i, 0] * s > 0]
        )
        p = base[ids]
        upper, fore, hand = arm_maps(s)
        t_up = (p - a) @ unit(b - a)
        t_fore = (p - b) @ unit(unit(b - a) + unit(c - b))
        t_hand = (p - c) @ unit(c - b)
        q = upper(p)
        k = smoothstep(-0.035, 0.035, t_fore)[:, None]
        q = q + (fore(p) - q) * k
        k = smoothstep(-0.018, 0.022, t_hand)[:, None]
        q = q + (hand(p) - q) * k
        k = smoothstep(-0.015, 0.06, t_up)[:, None]
        out[ids] = out[ids] + (q - out[ids]) * k
    return out


warped = warp()


EYE_K = 1.08
HEAD_LOW = {44, 45, 46, 47, 48, 49}


def shape_face(p):
    """Larger, more open eyes and smaller ears than the base face."""
    for s in (1, -1):
        eye = head_map(app(s * 0.0473, 1.4633, 0.0804))
        d = p - (eye + [0, 0, 0.04])
        dist = np.sqrt(d[:, 0] ** 2 + d[:, 1] ** 2 + (d[:, 2] * 0.7) ** 2)
        w = (1 - smoothstep(0.052, 0.095, dist))[:, None]
        grow = (p - eye) * [EYE_K - 1, EYE_K - 1 + 0.06, 0]
        p += grow * w
    # A narrower jaw: the base face is round like a child's.
    head = np.array([bool(vert_sets[i] & HEAD_LOW) for i in range(len(p))])
    narrow = 0.11 * smoothstep(0.735, 0.655, p[:, 1]) * smoothstep(0.565, 0.6, p[:, 1])
    p[:, 0] *= 1 - np.where(head, narrow, 0.0)
    for i in range(len(p)):
        if 29 in vert_sets[i] and not vert_sets[i] - {29}:
            s = 1 if p[i, 0] > 0 else -1
            root = head_map(app(s * 0.105, 1.445, -0.005))
            p[i] = root + (p[i] - root) * 0.74


shape_face(warped)

# ------------------------------------------------------------ weights


def blend(*pairs):
    out = {}
    for bone, w in pairs:
        if w > 1e-3:
            out[bone] = out.get(bone, 0.0) + float(w)
    return out or {"pelvis": 1.0}


def w_torso(v):
    """Shared by skin and every garment on the trunk, so that layers never cross."""
    out = []
    for x, y, _ in v:
        a = smoothstep(0.02, 0.22, y)
        b = smoothstep(0.2, 0.42, y)
        pelvis, spine, chest = 1 - a, a * (1 - b), a * b
        side = "left" if x > 0 else "right"
        clav = chest * smoothstep(0.08, 0.17, abs(x)) * smoothstep(0.36, 0.48, y)
        neck = smoothstep(0.5, 0.56, y) * (1 - smoothstep(0.09, 0.12, abs(x)))
        head = neck * smoothstep(0.575, 0.625, y)
        rest = 1 - neck
        out.append(
            blend(
                ("pelvis", pelvis * rest),
                ("spine", spine * rest),
                ("chest", (chest - clav) * rest),
                (f"{side}Shoulder", clav * rest),
                ("neck", neck - head),
                ("head", head),
            )
        )
    return out


def w_arm(v):
    out = []
    for x, y, _ in v:
        side = "left" if x > 0 else "right"
        d = abs(x)
        into = smoothstep(0.13, 0.25, d)
        clav = (1 - into) * smoothstep(0.08, 0.17, d)
        elbow = smoothstep(ELBOW_X - 0.045, ELBOW_X + 0.045, d)
        wrist = smoothstep(WRIST_X - 0.025, WRIST_X + 0.02, d)
        twist_u = smoothstep(0.15, 0.8, (d - SHOULDER_X) / ARM)
        twist_f = smoothstep(0.15, 0.85, (d - ELBOW_X) / FORE)
        upper = into * (1 - elbow)
        fore = into * elbow * (1 - wrist)
        out.append(
            blend(
                ("chest", 1 - into - clav),
                (f"{side}Shoulder", clav),
                (f"{side}UpperArm", upper * (1 - twist_u)),
                (f"{side}UpperArmTwist", upper * twist_u),
                (f"{side}Forearm", fore * (1 - twist_f)),
                (f"{side}ForearmTwist", fore * twist_f),
                (f"{side}Hand", into * elbow * wrist),
            )
        )
    return out


def w_leg(v):
    out = []
    for x, y, _ in v:
        side = "left" if x > 0 else "right"
        hip = smoothstep(0.05, -0.16, y)
        # Near the middle the seat stays with the pelvis, so the crotch stretches.
        hip *= 0.35 + 0.65 * smoothstep(0.0, 0.09, abs(x))
        knee = smoothstep(-THIGH + 0.085, -THIGH - 0.085, y)
        out.append(
            blend(
                ("pelvis", (1 - hip) * (1 - knee)),
                (f"{side}Thigh", hip * (1 - knee)),
                (f"{side}Shin", knee),
            )
        )
    return out


def rigid(bone):
    return lambda v: [{bone: 1.0}] * len(v)


def w_head(v):
    """Head and neck: the whole width of the head follows it, ears included."""
    out = []
    for _, y, _ in v:
        neck = smoothstep(0.5, 0.56, y)
        head = neck * smoothstep(0.575, 0.625, y)
        out.append(blend(("chest", 1 - neck), ("neck", neck - head), ("head", head)))
    return out


def w_collar(v):
    """The collar stands on the chest and gives way a little to the neck."""
    out = []
    for _, y, _ in v:
        neck = 0.35 * smoothstep(0.54, 0.61, y)
        out.append(blend(("chest", 1 - neck), ("neck", neck)))
    return out


# ------------------------------------------------------------ joints


def set_center(ids, side_sign):
    """Centre of the border between face sets, on one side, after warping."""
    idx = [i for i in range(len(base)) if ids <= vert_sets[i] and base[i, 0] * side_sign > 0]
    return warped[idx].mean(0)


def joints():
    out = [
        ("pelvis", (0, 0, 0)),
        ("spine", (0, CHEST_Y * 0.45, 0)),
        ("chest", (0, CHEST_Y, 0)),
        ("head", tuple(HEAD_PIVOT)),
        ("neck", (0, 0.515, 0)),
    ]
    finger_sets = {
        "Thumb": ({273, 359}, {359, 285}, {285, 284}),
        "Index": ({273, 278}, {278, 283}, {283, 282}),
        "Middle": ({273, 277}, {277, 279}, {279, 272}),
        "Ring": ({273, 280}, {280, 274}, {274, 275}),
        "Pinky": ({273, 281}, {281, 286}, {286, 276}),
    }
    for side, s in SIDES:
        out += [
            (f"{side}Shoulder", (s * 0.05, CHEST_Y, 0)),
            (f"{side}UpperArm", (s * SHOULDER_X, CHEST_Y, 0)),
            (f"{side}UpperArmTwist", (s * (SHOULDER_X + ARM * 0.5), CHEST_Y, 0)),
            (f"{side}Forearm", (s * ELBOW_X, CHEST_Y, 0)),
            (f"{side}ForearmTwist", (s * (ELBOW_X + FORE * 0.5), CHEST_Y, 0)),
            (f"{side}Hand", (s * WRIST_X, CHEST_Y, 0)),
        ]
        for finger, rings in finger_sets.items():
            for n, ring in enumerate(rings):
                out.append((f"{side}{finger}{n + 1}", tuple(set_center(ring, s))))
        out += [
            (f"{side}Thigh", (s * HIP_X, 0, 0)),
            (f"{side}Shin", (s * HIP_X, -THIGH, 0)),
            (f"{side}Foot", (s * HIP_X, ANKLE_Y, 0)),
            (f"{side}Toe", (s * (HIP_X + 0.012), FLOOR_Y + 0.045, 0.095)),
            (f"{side}Bun", (s * 0.105, 0.915, -0.035)),
            (f"{side}Strand", (s * 0.118, 0.83, 0.075)),
        ]
    return out


# ------------------------------------------------------------ hands (skin with finger weights)

FINGER_BONE = {
    359: "Thumb1",
    285: "Thumb2",
    284: "Thumb3",
    278: "Index1",
    283: "Index2",
    282: "Index3",
    277: "Middle1",
    279: "Middle2",
    272: "Middle3",
    280: "Ring1",
    274: "Ring2",
    275: "Ring3",
    281: "Pinky1",
    286: "Pinky2",
    276: "Pinky3",
    273: "Hand",
}


def hand_weights():
    """From the face sets (one per finger segment), smoothed once over the mesh."""
    incident = [[] for _ in range(len(base))]
    for f, s in zip(faces, face_sets):
        for v in f:
            incident[v].append(int(s))
    near = [set() for _ in range(len(base))]
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            near[a].add(b)
            near[b].add(a)
    raw = []
    for i in range(len(base)):
        side = "left" if base[i, 0] > 0 else "right"
        w = {}
        for s in incident[i]:
            if s in FINGER_BONE:
                bone = side + FINGER_BONE[s]
                w[bone] = w.get(bone, 0) + 1 / len(incident[i])
        raw.append(w)
    out = []
    forearm = w_arm(warped)
    for i in range(len(base)):
        if not raw[i]:
            out.append(forearm[i])
            continue
        w = {k: v * 0.6 for k, v in raw[i].items()}
        others = [raw[j] for j in near[i] if raw[j]]
        for r in others:
            for k, v in r.items():
                w[k] = w.get(k, 0) + v * 0.4 / len(others)
        share = 1 - sum(raw[i].values())
        for k, v in forearm[i].items():
            w[k] = w.get(k, 0) + v * share
        out.append(w)
    return out


HAND_W = hand_weights()

# ------------------------------------------------------------ skin

meshes: list[Mesh] = []


def part(material, face_ids, weights_by_vertex=None, weights=None, offset=0.0):
    """A copy of some faces of the warped body, pushed out along the normals."""
    used = sorted({v for i in face_ids for v in faces[i]})
    remap = {v: k for k, v in enumerate(used)}
    mesh = Mesh(material, warped[used], [[remap[v] for v in faces[i]] for i in face_ids])
    if offset:
        mesh.v = mesh.v + mesh.normals() * offset
    if weights_by_vertex is not None:
        table = {tuple(np.round(mesh.v[k], 6)): weights_by_vertex[v] for k, v in enumerate(used)}
        mesh.weights = lambda pts: [table[tuple(np.round(p, 6))] for p in pts]
    else:
        mesh.weights = weights
    meshes.append(mesh)
    return mesh


centres = np.array([warped[f].mean(0) for f in faces])
MOUTH = head_map(app(0.0, 1.383, 0.115))

skin_head, skin_trunk, skin_hands = [], [], []
for i, f in enumerate(faces):
    s = int(face_sets[i])
    x, y, z = centres[i]
    if s in HAND_SETS or (s == 262 and abs(x) > WRIST_X - 0.06):
        skin_hands.append(i)
    elif s in HEAD_SETS:
        if s != 49:
            skin_head.append(i)
    elif s in (256, 258, 259) and y > 0.04 and abs(x) < 0.2:
        # What the top and the jacket cover completely is never seen.
        if not (0.255 < y < 0.34 or (z < -0.02 and 0.255 < y < 0.48) or (abs(x) > 0.11 and 0.27 < y < 0.46)):
            skin_trunk.append(i)

# Skin of head and neck keeps one shared weight function so that the seam stays closed.
part("skin", skin_head, weights=w_head)
part("skin", skin_trunk, weights=w_torso)
part("skin", skin_hands, weights_by_vertex=HAND_W)

# ------------------------------------------------------------ helpers on the body surface


def bvh_of(sets):
    ids = [i for i in range(len(faces)) if int(face_sets[i]) in sets]
    return BVHTree.FromPolygons([Vector(p) for p in warped], [faces[i] for i in ids])


head_bvh = bvh_of(HEAD_SETS - {29, 49, 27})
lid_bvh = bvh_of(HEAD_SETS - {29, 49})
trunk_bvh = bvh_of({6, 256, 257, 258, 259})


def front(x, y, lift=0.0):
    """The point of the face at (x, y), `lift` in front of the skin."""
    hit = head_bvh.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)))
    z = hit[0].z if hit[0] is not None else 0.1
    return np.array([x, y, z + lift])


def radius(bvh, origin, direction, fallback, limit):
    """Distance from `origin` to the outermost surface along `direction`."""
    o, d = Vector(origin), Vector(direction).normalized()
    far = o + d * limit
    hit = bvh.ray_cast(far, -d, limit)
    return (hit[0] - o).length if hit[0] is not None else fallback


# ------------------------------------------------------------ crop top


def crop_top():
    seg = 30
    low = 0.235

    def neckline(th):
        a = abs((th + math.pi) % (2 * math.pi) - math.pi)
        return float(np.interp(a, [0, 0.35, 0.75, 1.4, 2.2, math.pi], [0.384, 0.392, 0.43, 0.39, 0.41, 0.41]))

    def point(th, y, ease):
        d = (math.sin(th), 0.0, math.cos(th))
        r = radius(trunk_bvh, (0, y, -0.004), d, 0.11, 0.35) + ease
        return np.array([d[0] * r, y, d[2] * r - 0.004])

    angles = [2 * math.pi * j / seg for j in range(seg)]
    rings = [[point(th, low + (neckline(th) - low) * k / 7, 0.009) for th in angles] for k in range(8)]
    meshes.append(loft("top", rings, True, w_torso, [np.array([0, r[0][1], -0.004]) for r in rings]))
    for ring in (rings[0], rings[-1]):
        meshes.append(tube("panel", ring + [ring[0]], 0.0045, 4, w_torso, cap=False, up=(0, 1, 0)))


crop_top()

# ------------------------------------------------------------ eyes, brows, lashes


def eyes():
    for side, s in SIDES:
        centre = head_map(app(s * 0.0473, 1.4633, 0.0804))
        r = 0.0372 * HEAD_K * EYE_K
        aim = unit([s * 0.07, -0.02, 1])
        right = unit(np.cross([0, 1, 0], aim))
        up = np.cross(aim, right)

        def cap(material, angle0, angle1, lift, sx=1.0, sy=1.0, off=(0.0, 0.0), rings=4, seg=24):
            """A ring band on the eyeball around the line of sight (angles from it)."""
            out = []
            for k in range(rings + 1):
                a = angle0 + (angle1 - angle0) * k / rings
                ring = []
                for j in range(seg):
                    th = 2 * math.pi * j / seg
                    ax = math.sin(a) * math.cos(th) * sx + off[0]
                    ay = math.sin(a) * math.sin(th) * sy + off[1]
                    az = math.sqrt(max(0.0, 1 - ax * ax - ay * ay))
                    ring.append(centre + (right * ax + up * ay + aim * az) * (r + lift))
                out.append(ring)
            meshes.append(loft(material, out, True, w_head, [centre] * (rings + 1)))

        cap("eyeWhite", 0.5, 1.45, 0.0, rings=4)
        cap("irisRim", 0.4, 0.52, 0.0004, sy=1.08, rings=1)
        cap("iris", 0.2, 0.41, 0.0005, sy=1.08, rings=2)
        cap("ink", 0.0005, 0.21, 0.0008, sy=1.12, rings=2)
        cap("shine", 0.0005, 0.1, 0.0022, off=(-0.16, 0.2), rings=2, seg=12)
        cap("shine", 0.0005, 0.045, 0.0022, off=(0.17, -0.15), rings=1, seg=10)

        # Lashes: along the line where the upper lid starts to cover the eyeball.
        edge = []
        for x in np.linspace(centre[0] - s * r * 0.86, centre[0] + s * r * 0.9, 13):
            for y in np.arange(centre[1], centre[1] + r, 0.0012):
                rest_ = r * r - (x - centre[0]) ** 2 - (y - centre[1]) ** 2
                ball = centre[2] + math.sqrt(max(rest_, 0.0))
                hit = lid_bvh.ray_cast(Vector((x, y, 1.0)), Vector((0, 0, -1)))[0]
                if hit is not None and hit[2] > ball:
                    edge.append(np.array([x, y + 0.001, hit[2] + 0.002]))
                    break
        pts = np.array(edge)
        pts[1:-1, 1:] = (pts[:-2, 1:] + 2 * pts[1:-1, 1:] + pts[2:, 1:]) / 4
        path = np.vstack([pts, pts[-1] + np.array([s * 0.014, 0.01, -0.004])])
        widths = np.interp(np.linspace(0, 1, len(path)), [0, 0.15, 0.7, 0.9, 1], [0.0014, 0.0034, 0.0056, 0.0048, 0.0008])
        meshes.append(tube("ink", path, widths, 5, w_head, squash=0.6))

        brow = catmull(
            [
                front(s * 0.028, 0.789, 0.004),
                front(s * 0.06, 0.801, 0.004),
                front(s * 0.094, 0.793, 0.003),
            ],
            5,
        )
        meshes.append(
            tube("hair", brow, np.linspace(0.0092, 0.0035, len(brow)), 6, w_head, squash=0.5)
        )


def mouth():
    """An open smile laid over the neutral mouth of the base: dark gap, teeth and two lips."""
    half = 0.036
    xs = np.linspace(-half, half, 17)
    u = xs / half
    top_y = 0.6305 + 0.0115 * u**2
    low_y = 0.6115 + 0.0305 * u**2
    depth = np.array(
        [max(front(x, a + 0.007)[2], front(x, b - 0.008)[2]) for x, a, b in zip(xs, top_y, low_y)]
    )
    depth = np.convolve(np.pad(depth, 2, mode="edge"), np.ones(5) / 5, "valid")

    def band(material, upper, lower, lift):
        rings = [
            [(x, a, z + lift), (x, b, z + lift)] for x, a, b, z in zip(xs, upper, lower, depth)
        ]
        meshes.append(loft(material, rings, False, w_head, [np.array([x, y, 0]) for x, y in zip(xs, upper)]))

    band("mouth", top_y, low_y, 0.0015)
    teeth = np.maximum(top_y - 0.0085 * (1 - u**2), low_y)
    band("teeth", top_y, teeth, 0.0028)
    for ys, thick, shift in ((top_y, 0.0042, 0.0022), (low_y, 0.0052, -0.0028)):
        path = np.stack([xs, ys + shift * (1 - u**2), depth + 0.0015], 1)
        widths = 0.0012 + (thick - 0.0012) * (1 - u**4)
        meshes.append(tube("lips", path, widths, 7, w_head, squash=0.75, up=(0, 0, 1)))


mouth()


def cheeks_and_navel():
    for s in (1, -1):
        for k, (scale, lift) in enumerate(((1.0, 0.0024), (0.62, 0.003))):
            rings = []
            for t in (0.02, 0.3, 0.55, 0.8, 1.0):
                ring = []
                for a in np.linspace(0, 2 * math.pi, 12, endpoint=False):
                    x = s * 0.082 + math.cos(a) * 0.026 * scale * t
                    y = 0.664 + math.sin(a) * 0.015 * scale * t
                    ring.append(front(x, y, lift))
                rings.append(ring)
            meshes.append(loft("blush", rings, True, w_head, [np.array([s * 0.082, 0.664, -1])] * 5))
    z = radius(trunk_bvh, (0, 0.165, -0.004), (0, 0, 1), 0.1, 0.35) - 0.004
    meshes.append(ellipsoid("navel", (0, 0.165, z + 0.0012), (0.0042, 0.0075, 0.0016), 8, 6, w_torso))


cheeks_and_navel()

eyes()

# ------------------------------------------------------------ hair

HEAD_C = head_map(app(0.0, 1.49, 0.0))


def scalp_radius(direction):
    return radius(head_bvh, HEAD_C, direction, 0.14, 0.4)


def hairline(theta):
    """Lowest angle from the top (phi) that still carries hair; theta 0 is the front."""
    a = abs((theta + math.pi) % (2 * math.pi) - math.pi)
    return float(np.interp(a, [0, 0.35, 0.8, 1.15, 1.45, 1.75, 2.2, math.pi], [0.96, 1.04, 1.28, 1.62, 1.42, 1.9, 2.3, 2.42]))


def scalp(theta, phi, lift):
    d = np.array([math.sin(phi) * math.sin(theta), math.cos(phi), math.sin(phi) * math.cos(theta)])
    return HEAD_C + d * (scalp_radius(d) + lift)


def hide_scalp():
    """Skin that the hair cap covers completely is never seen."""
    for mesh in meshes:
        if mesh.material != "skin" or mesh.weights is not w_head:
            continue
        kept = []
        for f in mesh.f:
            d = mesh.v[f] - HEAD_C
            phi = np.arccos(np.clip(d[:, 1] / np.linalg.norm(d, axis=1), -1, 1))
            theta = np.arctan2(d[:, 0], d[:, 2])
            covered = d[:, 1] > -0.05
            if not all(c and q < hairline(t) - 0.15 for c, q, t in zip(covered, phi, theta)):
                kept.append(f)
        used = sorted({v for f in kept for v in f})
        remap = {v: k for k, v in enumerate(used)}
        normals_before = mesh.normals()
        mesh.f = [[remap[v] for v in f] for f in kept]
        mesh.v = mesh.v[used]
        mesh.fixed_normals = normals_before[used]


def hair():
    cols, rows = 48, 11
    for c in range(cols):
        # Strands: alternating columns, a few of them in the highlight color.
        name = "hairStreak" if c % 8 in (2, 3) else "hair"
        grid = []
        for k in range(3):
            theta = 2 * math.pi * (c + k / 2) / cols
            line = hairline(theta)
            col = []
            for r in range(rows + 1):
                t = r / rows
                phi = 0.02 + (line - 0.02) * t
                a = abs((theta + math.pi) % (2 * math.pi) - math.pi)
                parting = 0.008 * math.exp(-((math.sin(theta) * math.sin(phi) / 0.07) ** 2)) if a < 1.6 or a > 2.6 else 0.0
                lift = 0.016 * (1 - t**6) + 0.0015 + (0.0022 if k == 1 else 0.0) - parting
                col.append(scalp(theta, phi, lift))
            grid.append(col)
        grid = np.array(grid)
        rings = [grid[:, r] for r in range(rows + 1)]
        meshes.append(loft(name, rings, False, w_head, [HEAD_C] * (rows + 1)))

    for side, s in SIDES:
        bone = rigid(f"{side}Bun")
        seat = scalp(s * 1.75, 0.72, 0.0)
        out = unit(seat - HEAD_C)
        centre = seat + out * 0.052
        axis = unit(out)
        u = unit(np.cross([0, 0, 1], axis))
        v = np.cross(axis, u)
        # A coiled bun: rings of a twisted rope.
        for k, (h, rad, thick, name) in enumerate(
            [
                (-0.026, 0.044, 0.026, "hair"),
                (0.002, 0.047, 0.028, "hair"),
                (0.027, 0.034, 0.025, "hairStreak"),
                (0.043, 0.015, 0.02, "hair"),
            ]
        ):
            loop = [
                centre
                + 1.14 * axis * (h + 0.007 * math.sin(3 * a + k))
                + (u * math.cos(a) + v * math.sin(a)) * rad * 1.16
                for a in np.linspace(0, 2 * math.pi, 16)
            ]
            meshes.append(tube(name, loop, thick * 1.14, 7, bone, cap=False, up=axis))
        # Spiky ends.
        for k in range(11):
            a = 2 * math.pi * k / 11 + 0.3
            radial = u * math.cos(a) + v * math.sin(a)
            start = centre + radial * 0.048
            mid = centre + radial * 0.092 + axis * 0.022
            tip = centre + radial * (0.112 + 0.016 * (k % 3)) + axis * 0.012 - np.array([0, 0.022, 0])
            path = catmull([start, mid, tip], 3)
            name = "hairStreak" if k % 3 == 0 else "hair"
            meshes.append(tube(name, path, np.linspace(0.016, 0.0015, len(path)), 4, bone, squash=0.6))

        # Two long strands that frame the face.
        strand = rigid(f"{side}Strand")
        root = scalp(s * 0.62, 0.9, 0.012)
        path = catmull(
            [
                root,
                np.array([s * 0.122, 0.835, 0.09]),
                np.array([s * 0.14, 0.73, 0.082]),
                np.array([s * 0.131, 0.63, 0.085]),
                np.array([s * 0.108, 0.565, 0.1]),
            ],
            5,
        )
        widths = np.interp(np.linspace(0, 1, len(path)), [0, 0.2, 0.75, 1], [0.012, 0.0145, 0.0095, 0.0012])

        def hang(pts, side=side):
            return [
                blend((f"{side}Strand", smoothstep(0.835, 0.78, y)), ("head", 1 - smoothstep(0.835, 0.78, y)))
                for _, y, _ in pts
            ]

        meshes.append(tube("hair", path, widths, 6, hang, squash=0.55))
        meshes.append(
            tube("hairStreak", path + np.array([s * 0.004, 0, 0.006]), widths * 0.42, 4, hang, squash=0.55)
        )
        del strand


hair()
hide_scalp()

# ------------------------------------------------------------ clips, glasses, earrings


def badge(material, outline, pos, normal, size_depth=0.007, roll=0.0, weights=w_head):
    n = unit(normal)
    outline = [(x * 1.45, y * 1.45) for x, y in outline]
    right = unit(np.cross([0, 1, 0], n))
    up = np.cross(n, right)
    c, s = math.cos(roll), math.sin(roll)
    right, up = right * c + up * s, up * c - right * s
    meshes.append(flat_shape(material, outline, pos, right, up, size_depth, weights))


def butterfly(material, pos, normal, size, roll, weights):
    wing = [(0.06, 0.05), (0.5, 0.62), (0.96, 0.6), (1.0, 0.2), (0.55, 0.0), (0.86, -0.28), (0.74, -0.66), (0.36, -0.62), (0.06, -0.08)]
    n = unit(normal)
    for s in (1, -1):
        outline = [(s * x * size, y * size) for x, y in wing]
        badge(material, outline if s > 0 else outline[::-1], pos, n, 0.007, roll, weights)
    right = unit(np.cross([0, 1, 0], n))
    up = np.cross(n, right)
    c, sn = math.cos(roll), math.sin(roll)
    axis = up * c - right * sn
    body_path = [pos + n * 0.009 - axis * size * 0.45, pos + n * 0.009 + axis * size * 0.4]
    meshes.append(tube("frame", body_path, 0.0032, 6, weights))


def clips():
    for side, s in SIDES:
        bun = rigid(f"{side}Bun")
        seat = scalp(s * 1.75, 0.72, 0.0)
        out = unit(seat - HEAD_C)
        centre = seat + out * 0.052
        face = unit([s * 0.25, 0.25, 1])
        butterfly("clipYellow" if s > 0 else "clipCyan", centre + np.array([-s * 0.01, 0.045, 0.07]), face, 0.03, s * 0.3, bun)
        butterfly("clipPink" if s < 0 else "clipYellow", centre + np.array([s * 0.035, -0.028, 0.068]), face, 0.028, -s * 0.2, bun)
        # A row of snap clips along the front of the hair.
        for k, (theta, phi, name, shape) in enumerate(
            [
                (0.28, 0.8, "clipCyan", "tri"),
                (0.52, 0.9, "clipPink", "tri"),
                (0.76, 1.06, "clipYellow", "star"),
            ]
        ):
            pos = scalp(s * theta, phi, 0.021)
            normal = unit(pos - HEAD_C)
            outline = (
                star(5, 0.018, 0.008)
                if shape == "star"
                else [(-0.007, 0.022), (-0.012, -0.016), (0.012, -0.016), (0.007, 0.022)]
            )
            badge(name, outline, pos, normal, 0.007, s * (0.35 + 0.2 * k))


clips()


def glasses():
    y = head_map(app(0, 1.449, 0))[1] - 0.022
    for s in (1, -1):
        centre = np.array([s * 0.064, y, front(s * 0.062, y)[2] + 0.028])
        centre[2] = max(centre[2], front(s * 0.03, y)[2] + 0.014)
        turn = s * 0.2
        right = np.array([math.cos(turn), 0, -math.sin(turn)])
        normal = np.array([math.sin(turn), 0, math.cos(turn)])
        rx, ry = 0.042, 0.024
        loop = [
            centre + right * math.cos(a) * rx + np.array([0, math.sin(a) * ry, 0])
            for a in np.linspace(0, 2 * math.pi, 25)
        ]
        meshes.append(tube("frame", loop, 0.0033, 6, w_head, cap=False, up=normal))
        rings = []
        for k in (0.02, 0.55, 0.97):
            rings.append(
                [
                    centre
                    + right * math.cos(a) * rx * k
                    + np.array([0, math.sin(a) * ry * k, 0])
                    + normal * 0.004 * (1 - k * k)
                    for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)
                ]
            )
        meshes.append(loft("lens", rings, True, w_head, [centre - normal] * 3))
        hinge = centre + right * s * rx
        ear = head_map(app(s * 0.102, 1.45, -0.012))
        arm = catmull([hinge, hinge + np.array([s * 0.027, 0.002, -0.04]), ear], 6)
        meshes.append(tube("frame", arm, 0.0028, 6, w_head))
        inner = centre - right * s * rx
        meshes.append(
            tube("frame", catmull([inner, np.array([0, y + 0.012, inner[2] + 0.012])], 4), 0.0028, 6, w_head)
        )
        # Hoop earrings.
        lobe = head_map(app(s * 0.108, 1.408, -0.022))
        hoop = [
            lobe + np.array([math.sin(a) * 0.007 * s, -0.022 + math.cos(a) * 0.024, math.sin(a) * 0.022])
            for a in np.linspace(0, 2 * math.pi, 19)
        ]
        meshes.append(tube("frame", hoop, 0.0032, 5, w_head, cap=False, up=(1, 0, 0)))


glasses()

# ------------------------------------------------------------ jacket

SEGMENTS = 34


def trunk_ring(y, ease, theta, depth_ease=None, cap_x=0.185):
    """Point of the jacket shell at height y and angle theta (0 = front)."""
    axis = (0.0, min(y, 0.47), -0.004)
    d = (math.sin(theta), 0.0, math.cos(theta))
    r = radius(trunk_bvh, axis, d, 0.11, 0.35)
    side = abs(math.sin(theta))
    r += ease if depth_ease is None else ease * side + depth_ease * (1 - side)
    x, z = d[0] * r, d[2] * r + axis[2]
    return np.array([max(-cap_x, min(cap_x, x)), y, z])


def jacket():
    hem, shoulder = 0.215, 0.5
    levels = np.linspace(hem, shoulder, 18)
    seams = (0.252, 0.34, 0.425)

    def puff(y):
        gap = min(abs(y - q) for q in seams)
        return 0.014 + 0.019 * min(1.0, gap / 0.035) ** 0.5

    def gap(y):
        return float(np.interp(y, [hem, 0.3, 0.42, 0.5], [0.52, 0.5, 0.48, 0.7]))

    shell = []
    for y in levels:
        g = gap(y)
        shell.append([trunk_ring(y, puff(y), g + (2 * math.pi - 2 * g) * j / (SEGMENTS - 1)) for j in range(SEGMENTS)])
    # Shoulders close toward the collar.
    top = shell[-1]
    neck_r = 0.082
    g = gap(shoulder)
    collar_base = []
    for j in range(SEGMENTS):
        th = g + (2 * math.pi - 2 * g) * j / (SEGMENTS - 1)
        collar_base.append(np.array([math.sin(th) * neck_r, 0.545, math.cos(th) * neck_r - 0.008]))
    for t in (0.35, 0.7, 1.0):
        ring = []
        for a, b in zip(top, collar_base):
            p = a + (b - a) * t
            p[1] += 0.022 * math.sin(math.pi * t)
            ring.append(p)
        shell.append(ring)
    # Split into bands: ribbed hem, chrome body, colored yoke.
    centres_ = [np.array([0, min(r[0][1], 0.44), -0.004]) for r in shell]
    for name, lo, hi in (("panel", hem - 0.01, 0.252), ("jacket", 0.252, 0.41), ("panel", 0.41, 9)):
        rows = [i for i, y in enumerate(levels) if lo - 0.008 <= y <= hi + 0.008]
        if hi > 1:
            rows = [i for i, y in enumerate(levels) if y >= lo - 0.008] + [len(levels), len(levels) + 1, len(levels) + 2]
        meshes.append(loft(name, [shell[i] for i in rows], False, w_torso, [centres_[i] for i in rows]))
    # Colored side panels.
    for s in (1, -1):
        strip = [[trunk_ring(y, puff(y) + 0.003, s * th) for th in (1.42, 1.57, 1.72)] for y in levels[2:-4]]
        meshes.append(loft("panel", strip, False, w_torso, [np.array([0, r[0][1], 0]) for r in strip]))
    # Zip along both open edges.
    for edge in (0, -1):
        path = [r[edge] + np.array([0, 0, 0.004]) for r in shell]
        meshes.append(tube("frame", path[::2] + [path[-1]], 0.0052, 5, w_torso))
    meshes.append(
        flat_shape(
            "frame",
            [(-0.006, 0.014), (-0.009, -0.026), (0.009, -0.026), (0.006, 0.014)],
            shell[0][-1] + np.array([0, -0.004, 0.01]),
            (1, 0, 0),
            (0, 1, 0),
            0.006,
            w_torso,
        )
    )
    # Pocket flaps.
    for s in (1, -1):
        path = [trunk_ring(y, puff(y) + 0.004, s * t) for y, t in ((0.27, 1.0), (0.31, 0.88), (0.345, 0.82))]
        meshes.append(tube("panel", catmull(path, 5), 0.007, 6, w_torso, squash=0.5))
    # Standing collar, open in front.
    g = 0.72
    collar = []
    for h, r, dz in ((0.538, 0.09, 0.0), (0.575, 0.096, -0.004), (0.605, 0.108, -0.01), (0.6, 0.097, -0.01), (0.54, 0.075, -0.004)):
        collar.append(
            [
                np.array(
                    [
                        math.sin(th) * r,
                        h - 0.028 * max(0.0, math.cos(th)),
                        math.cos(th) * r - 0.012 + dz,
                    ]
                )
                for th in np.linspace(g, 2 * math.pi - g, 26)
            ]
        )
    meshes.append(loft("panel", collar, False, w_collar, [np.array([0, 0.56, -0.012])] * 5))
    sleeves()


def sleeves():
    cuff = WRIST_X - 0.05
    xs = np.linspace(0.085, cuff, 32)
    seams = (0.225, 0.4, 0.56, cuff)

    def sleeve_radius(x):
        base_r = float(np.interp(x, [0.085, 0.14, 0.18, 0.3, ELBOW_X, 0.6, cuff - 0.035, cuff], [0.03, 0.06, 0.07, 0.062, 0.062, 0.07, 0.065, 0.047]))
        gap = min(abs(x - q) for q in seams)
        return base_r + 0.011 * min(1.0, gap / 0.06) ** 0.5

    sides = 16
    for _, s in SIDES:
        rings = []
        for x in xs:
            r = sleeve_radius(x)
            drop = float(np.interp(x, [0.085, 0.15, 0.25], [0.045, 0.026, 0.006]))
            rings.append(
                [
                    np.array([s * x, CHEST_Y - drop + math.cos(a) * r, math.sin(a) * r])
                    for a in np.linspace(0, 2 * math.pi, sides + 1)
                ]
            )
        # The yoke goes on over the shoulder.
        cap = [r[0 : sides // 2 + 1] for x, r in zip(xs, rings) if x < 0.235]
        cap = [[p_ + (p_ - np.array([p_[0], CHEST_Y - 0.01, 0])) * 0.035 for p_ in r] for r in cap]
        meshes.append(loft("panel", cap, False, w_arm, [np.array([r[0][0], CHEST_Y - 0.02, 0]) for r in cap]))
        # Small patch on the shoulder, its point toward the hand.
        tilt = 0.55
        away = np.array([0.0, math.cos(tilt), math.sin(tilt)])
        along = np.array([-s, 0.0, 0.0])
        meshes.append(
            flat_shape(
                "panel",
                [(-0.017, 0.022), (-0.017, -0.006), (0.0, -0.022), (0.017, -0.006), (0.017, 0.022)],
                np.array([s * 0.26, CHEST_Y - 0.006, 0.0]) + away * (sleeve_radius(0.26) - 0.002),
                np.cross(along, away),
                along,
                0.006,
                w_arm,
            )
        )
        # Colored stripe along the underside.
        for name, lo, hi in (("jacket", 0, 6), ("panel", 6, 10), ("jacket", 10, sides)):
            meshes.append(
                loft(name, [r[lo : hi + 1] for r in rings], False, w_arm, [np.array([s * x, CHEST_Y - 0.008, 0]) for x in xs])
            )
        band = []
        for x, r in ((cuff - 0.005, 0.044), (cuff + 0.004, 0.05), (cuff + 0.04, 0.046), (cuff + 0.052, 0.032)):
            band.append(
                [
                    np.array([s * x, CHEST_Y + math.cos(a) * r, math.sin(a) * r])
                    for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)
                ]
            )
        meshes.append(loft("panel", band, True, w_arm))


jacket()

# ------------------------------------------------------------ pants


def merged(parts):
    """One mesh of several with the same material: normals run smoothly across the joins."""
    verts, out, start = [], [], 0
    for m in parts:
        verts.append(m.v)
        out += [[v + start for v in f] for f in m.f]
        start += len(m.v)
    return Mesh(parts[0].material, np.vstack(verts), out, parts[0].weights)


def pants():
    seg = 24
    split = -0.075
    angles = [2 * math.pi * j / seg for j in range(seg)]

    def hips(y, j):
        """Ring of the seat: close to the body at the waist, loose below."""
        d = (math.sin(angles[j]), math.cos(angles[j]))
        r = radius(trunk_bvh, (0, max(y, 0.0), -0.004), (d[0], 0.0, d[1]), 0.12, 0.4) + 0.012
        wide = float(np.interp(y, [split, 0.0, 0.105], [1.0, 0.85, 0.0]))
        loose = 1 / math.sqrt((d[0] / 0.215) ** 2 + (d[1] / 0.128) ** 2)
        r += (max(r, loose) - r) * wide
        return np.array([d[0] * r, y, d[1] * r - 0.004])

    seat = [[hips(y, j) for j in range(seg)] for y in (0.105, 0.075, 0.035, -0.02, split)]
    parts = [loft("pants", seat, True, w_leg)]

    bottom = FLOOR_Y + 0.142
    profile_y = [bottom, bottom + 0.035, -0.63, -THIGH - 0.05, -THIGH + 0.06, -0.24, split]
    profile_r = [0.112, 0.14, 0.134, 0.115, 0.122, 0.126, 0.118]
    profile_x = [0.15, 0.15, 0.147, 0.138, 0.132, 0.122, 0.106]
    ys = np.concatenate(
        [np.linspace(split, -0.31, 9), np.linspace(-0.34, -0.43, 5), np.linspace(-0.47, -0.6, 4), np.linspace(-0.63, bottom, 7)]
    )

    def at(y):
        return float(np.interp(y, profile_y, profile_r)), float(np.interp(y, profile_y, profile_x))

    def leg_point(s, y, a):
        r, cx = at(y)
        x = math.sin(a) * r
        if x < 0:  # The inner side stays flat, so the legs never merge.
            x *= float(np.interp(y, [-0.75, -0.45, -0.2], [0.8, 0.84, 0.96]))
        stack = math.exp(-(((y - bottom - 0.07) / 0.06) ** 2))
        knee = math.exp(-(((y + THIGH) / 0.07) ** 2))
        fold = 1 + 0.05 * stack * math.sin(3 * a + y * 95 * s) + 0.03 * knee * math.sin(2 * a + y * 130)
        return np.array([s * (cx + x * fold), y, math.cos(a) * r * 0.96 * fold - 0.004])

    for _, s in SIDES:
        # The top of each leg is half of the seat's lowest ring plus the line between the legs.
        top = []
        for j, a in enumerate(angles):
            if j <= seg // 2:
                p_ = hips(split, j)
                top.append(np.array([s * abs(p_[0]), split, p_[2]]))
            else:
                top.append(np.array([0.0, split, seat[-1][0][2] * math.cos(a) * 0.96]))
        rings = []
        for y in ys:
            down = float(smoothstep(0.0, 0.17, split - y))
            rings.append([top[j] + (leg_point(s, y, a) - top[j]) * down for j, a in enumerate(angles)])
            rings[-1] = [np.array([q[0], y, q[2]]) for q in rings[-1]]
        mids = [np.array([s * at(y)[1], y, -0.004]) for y in ys]
        parts.append(loft("pants", rings, True, w_leg, mids))
        low = rings[-1]
        mid = mids[-1]
        hem = [low, [mid + (p_ - mid) * 1.04 + [0, 0.018, 0] for p_ in low]]
        meshes.append(loft("pants", hem, True, w_leg, [mid, mid]))
        inside = [low, [mid + (p_ - mid) * 0.45 + [0, 0.07, 0] for p_ in low]]
        meshes.append(loft("pants", inside, True, w_leg, [mid, mid]).flipped())

        def seam(y, a0, a1, n, thick=0.0042, lift=1.012):
            path = []
            for a in np.linspace(a0, a1, n):
                q = leg_point(s, y, a)
                c = np.array([s * at(y)[1], y, -0.004])
                path.append(c + (q - c) * lift)
            meshes.append(tube("pants", path, thick, 4, w_leg, cap=False, up=(0, 1, 0)))

        # Knee panel.
        for y in (-THIGH + 0.075, -THIGH - 0.09):
            seam(y, 0, 2 * math.pi, 19)
        # Patch pocket on the front of the thigh: its top edge slants outward.
        outline = [(0.15, -0.075), (0.62, -0.075), (1.35, -0.145), (1.35, -0.25), (0.15, -0.25), (0.15, -0.075)]
        path = []
        for (a0, y0), (a1, y1) in zip(outline, outline[1:]):
            for t in np.linspace(0, 1, 4, endpoint=False):
                y = y0 + (y1 - y0) * t
                q = leg_point(s, min(y, -0.25) if y < -0.245 else y, a0 + (a1 - a0) * t)
                down = float(smoothstep(0.0, 0.17, split - y))
                base_ = hips(split, max(0, min(seg // 2, round((a0 + (a1 - a0) * t) / (2 * math.pi) * seg))))
                base_ = np.array([s * abs(base_[0]), y, base_[2]])
                q = base_ + (q - base_) * down
                path.append(q + np.array([math.sin(a0 + (a1 - a0) * t) * s * 0.004, 0, 0.005]))
        meshes.append(tube("pants", path, 0.0036, 4, w_leg, cap=False))
        # Cargo pocket on the outside with its strap.
        pocket = []
        for y, grow in ((-0.35, 0.0), (-0.335, 0.022), (-0.215, 0.022), (-0.2, 0.0)):
            r, cx = at(y)
            pocket.append(
                [
                    np.array([s * (cx + math.sin(a) * (r + grow + 0.003)), y, math.cos(a) * (r + grow * 0.6) * 0.96])
                    for a in np.linspace(0.85, 2.3, 7)
                ]
            )
        meshes.append(loft("pants", pocket, False, w_leg, [np.array([s * 0.11, r_[0][1], 0]) for r_ in pocket]))
        r, cx = at(-0.35)
        out = cx + r + 0.028
        loop = catmull(
            [
                np.array([s * (out - 0.012), -0.27, 0.02]),
                np.array([s * out, -0.36, 0.028]),
                np.array([s * (out + 0.012), -0.46, 0.012]),
                np.array([s * out, -0.46, -0.012]),
                np.array([s * (out - 0.01), -0.31, -0.006]),
            ],
            4,
        )
        meshes.append(tube("cord", loop, 0.006, 5, w_leg))
        # Drawstring.
        front_z = seat[1][0][2] + 0.022
        cord = catmull(
            [
                np.array([s * 0.04, 0.092, front_z]),
                np.array([s * 0.048, 0.02, front_z + 0.008]),
                np.array([s * 0.052, -0.095, front_z + 0.004]),
            ],
            5,
        )
        meshes.append(tube("cord", cord, 0.0058, 5, w_leg))
    meshes.append(merged(parts))

    # Fly seam and waistband with its button.
    fly = [seat[i][0] + np.array([0.014, 0, 0.003]) for i in range(1, len(seat))]
    meshes.append(tube("pants", fly, 0.0038, 4, w_leg))
    band = []
    for y, grow in ((0.072, 1.035), (0.08, 1.075), (0.115, 1.075), (0.12, 1.0)):
        ring = []
        for p_ in seat[0 if y > 0.09 else 1]:
            ring.append(np.array([p_[0] * grow, y + 0.012 * max(0.0, -p_[2]) / 0.12, (p_[2] + 0.004) * grow - 0.004]))
        band.append(ring)
    meshes.append(loft("pants", band, True, w_leg))
    meshes.append(ellipsoid("frame", (0, 0.096, seat[0][0][2] + 0.01), (0.012, 0.012, 0.006), 10, 5, w_leg))


pants()

# ------------------------------------------------------------ sneakers


def shoes():
    def w_shoe(side):
        def fn(pts):
            return [
                blend((f"{side}Foot", 1 - smoothstep(0.065, 0.125, z)), (f"{side}Toe", smoothstep(0.065, 0.125, z)))
                for _, _, z in pts
            ]

        return fn

    z_keys = [-0.092, -0.08, -0.04, 0.02, 0.08, 0.135, 0.175, 0.19]
    half_w = [0.04, 0.07, 0.082, 0.084, 0.09, 0.087, 0.063, 0.029]
    upper_h = [0.115, 0.152, 0.168, 0.148, 0.118, 0.098, 0.082, 0.066]
    zs = np.linspace(-0.092, 0.19, 16)
    for side, s in SIDES:
        cx = s * (HIP_X + 0.012)
        weights = w_shoe(side)

        def section(z, y0, y1, grow, n=16, power=0.55):
            w = float(np.interp(z, z_keys, half_w)) + grow
            mid, half = (y0 + y1) / 2, (y1 - y0) / 2
            ring = []
            for a in np.linspace(0, 2 * math.pi, n, endpoint=False):
                c, sn = math.cos(a), math.sin(a)
                ring.append(
                    np.array(
                        [
                            cx + math.copysign(abs(c) ** power, c) * w,
                            mid + math.copysign(abs(sn) ** power, sn) * half,
                            z,
                        ]
                    )
                )
            return ring

        def block(material, y0, y1, grow, z0=-0.092, z1=0.19):
            span = [z for z in zs if z0 - 1e-6 <= z <= z1 + 1e-6]
            rings = [section(z, y0(z), y1(z), grow) for z in span]
            for ring_at, z, sign in ((0, span[0], -1), (len(span), span[-1], 1)):
                ym = (y0(z) + y1(z)) / 2
                rings.insert(ring_at, [np.array([cx, ym, z + sign * 0.008])] * 16)
            meshes.append(loft(material, rings, True, weights, [np.mean(r, 0) for r in rings]))

        rocker = lambda z: FLOOR_Y + 0.02 * smoothstep(0.1, 0.19, z) + 0.008 * smoothstep(-0.06, -0.092, z)
        # Chunky platform: colored tread, white midsole.
        block("sole", rocker, lambda z: rocker(z) + 0.038, 0.009)
        block("shoe", lambda z: rocker(z) + 0.036, lambda z: rocker(z) + 0.062, 0.003)
        top = lambda z: FLOOR_Y + float(np.interp(z, z_keys, upper_h))
        block("shoe", lambda z: rocker(z) + 0.056, top, 0.0)
        block("jacket", lambda z: rocker(z) + 0.06, lambda z: rocker(z) + 0.088, 0.0025, -0.092, 0.03)
        block("jacket", lambda z: rocker(z) + 0.06, lambda z: rocker(z) + 0.08, 0.0025, 0.13, 0.19)
        # Toe cap stripe, heel tab, collar and tongue.
        block("sole", lambda z: top(z) - 0.022, lambda z: top(z) - 0.002, -0.004, 0.09, 0.13)
        collar = [
            np.array([cx + math.cos(a) * 0.056, FLOOR_Y + 0.148 - 0.006 * math.sin(a), -0.012 + math.sin(a) * 0.058])
            for a in np.linspace(0, 2 * math.pi, 17)
        ]
        meshes.append(tube("sole", collar, 0.014, 6, weights, cap=False, up=(0, 1, 0)))
        tongue = catmull([np.array([cx, top(z) - 0.002, z]) for z in (0.025, 0.07, 0.115)] , 3)
        meshes.append(tube("sole", tongue, 0.028, 6, weights, squash=0.35, up=(0, 1, 0)))
        for k in range(4):
            z = 0.04 + 0.022 * k
            y = top(z) - 0.004
            w = 0.036 - 0.002 * k
            lace = catmull([np.array([cx - w, y - 0.004, z]), np.array([cx, y + 0.019, z + 0.008]), np.array([cx + w, y - 0.004, z])], 4)
            meshes.append(tube("shoe", lace, 0.0068, 4, weights))


shoes()

# ------------------------------------------------------------ write

PREVIEW = {
    "skin": (0.62, 0.36, 0.22),
    "lips": (0.5, 0.16, 0.14),
    "blush": (0.6, 0.15, 0.14),
    "navel": (0.25, 0.1, 0.06),
    "mouth": (0.08, 0.01, 0.02),
    "teeth": (0.9, 0.9, 0.88),
    "eyeWhite": (0.9, 0.9, 0.92),
    "irisRim": (0.05, 0.01, 0.1),
    "iris": (0.22, 0.08, 0.42),
    "ink": (0.01, 0.005, 0.02),
    "shine": (1.0, 1.0, 1.0),
    "hair": (0.03, 0.015, 0.05),
    "hairStreak": (0.23, 0.1, 0.45),
    "top": (0.015, 0.012, 0.025),
    "jacket": (0.65, 0.66, 0.7),
    "panel": (0.2, 0.05, 0.55),
    "pants": (0.06, 0.015, 0.16),
    "cord": (0.25, 0.08, 0.55),
    "frame": (0.55, 0.55, 0.62),
    "lens": (0.4, 0.05, 0.5),
    "shoe": (0.85, 0.85, 0.88),
    "sole": (0.2, 0.05, 0.55),
    "clipPink": (0.8, 0.05, 0.35),
    "clipYellow": (0.8, 0.6, 0.02),
    "clipCyan": (0.02, 0.55, 0.7),
}

Path(OUT).parent.mkdir(parents=True, exist_ok=True)
counts = {}
for mesh in meshes:
    counts[mesh.material] = counts.get(mesh.material, 0) + len(mesh.triangles())
print("COACH", dict(sorted(counts.items(), key=lambda kv: -kv[1])))
tris, verts, size = write_glb(OUT, joints(), meshes, PREVIEW)
print(f"COACH {OUT}: {tris} triangles, {verts} vertices, {size / 1024:.0f} KiB")
