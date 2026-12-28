"""Small readers for MakeHuman data (base mesh, targets, rig, proxies) and a
GLB writer. numpy only. All inputs are treated as data: nothing is executed."""
import json, struct
import numpy as np


def load_obj(path):
    V, VT, groups, g = [], [], {}, None
    for l in open(path):
        if l.startswith('v '):
            V.append([float(x) for x in l.split()[1:4]])
        elif l.startswith('vt '):
            VT.append([float(x) for x in l.split()[1:3]])
        elif l.startswith('g '):
            g = l.split()[1]
        elif l.startswith('f '):
            f = [[int(i) - 1 if i else -1 for i in (p.split('/') + [''])[:2]] for p in l.split()[1:]]
            groups.setdefault(g, []).append(f)
    return np.array(V), np.array(VT), groups


def load_target(path, n):
    D = np.zeros((n, 3))
    for l in open(path):
        if l.startswith('#') or not l.strip():
            continue
        p = l.split()
        D[int(p[0])] = [float(p[1]), float(p[2]), float(p[3])]
    return D


def three_json_faces(F):
    """three.js JSON v3 face stream -> list of (vidx[], uvidx[])"""
    out, i = [], 0
    while i < len(F):
        t = F[i]; i += 1
        n = 4 if t & 1 else 3
        v = F[i:i + n]; i += n
        if t & 2: i += 1
        uv = None
        if t & 4: i += 1
        if t & 8: uv = F[i:i + n]; i += n
        if t & 16: i += 1
        if t & 32: i += n
        if t & 64: i += 1
        if t & 128: i += n
        out.append((v, uv))
    return out


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def from_to(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    v = np.cross(a, b); c = a @ b
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)


def axis_scale(d, k):
    d = d / np.linalg.norm(d)
    return np.eye(3) + (k - 1) * np.outer(d, d)


def rot_axis(d, ang):
    d = d / np.linalg.norm(d)
    K = np.array([[0, -d[2], d[1]], [d[2], 0, -d[0]], [-d[1], d[0], 0]])
    return np.eye(3) + np.sin(ang) * K + (1 - np.cos(ang)) * K @ K


class Mesh:
    """indexed triangles with per-corner uvs welded to unique (v, vt) pairs"""
    def __init__(self, P, faces, UV=None, flip_v=False):
        key, self.src, uv, tri = {}, [], [], []
        for v, t in faces:
            ids = []
            for k in range(len(v)):
                kk = (v[k], t[k] if t is not None else -1)
                if kk not in key:
                    key[kk] = len(self.src); self.src.append(v[k])
                    u = UV[t[k]] if (t is not None and t[k] >= 0) else (0, 0)
                    uv.append((u[0], 1 - u[1]) if flip_v else (u[0], u[1]))
                ids.append(key[kk])
            for k in range(1, len(ids) - 1):
                tri.append((ids[0], ids[k], ids[k + 1]))
        self.src = np.array(self.src); self.P = P[self.src].copy()
        self.uv = np.array(uv, float); self.tri = np.array(tri, np.uint32)
        self.W = None; self.col = None; self.N = None

    def normals(self):
        # smooth across uv seams: accumulate on the source vertex
        fn = np.cross(self.P[self.tri[:, 1]] - self.P[self.tri[:, 0]], self.P[self.tri[:, 2]] - self.P[self.tri[:, 0]])
        acc = np.zeros((self.src.max() + 1, 3))
        for k in range(3):
            np.add.at(acc, self.src[self.tri[:, k]], fn)
        n = acc[self.src]
        self.N = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
        return self.N


def read_glb(path):
    f = open(path, 'rb').read()
    l = struct.unpack('<I', f[12:16])[0]
    return json.loads(f[20:20 + l]), f[20 + l + 8:]


def write_glb(path, gltf, chunks):
    """chunks: list of bytes, one per bufferView (in order); fills byteOffsets"""
    blob, off = b'', 0
    for i, c in enumerate(chunks):
        pad = (-len(blob)) % 4
        blob += b'\0' * pad
        gltf['bufferViews'][i]['byteOffset'] = len(blob); gltf['bufferViews'][i]['byteLength'] = len(c)
        blob += c
    blob += b'\0' * ((-len(blob)) % 4)
    gltf['buffers'] = [{'byteLength': len(blob)}]
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((-len(js)) % 4)
    with open(path, 'wb') as o:
        o.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        o.write(struct.pack('<II', len(js), 0x4E4F534A)); o.write(js)
        o.write(struct.pack('<II', len(blob), 0x004E4942)); o.write(blob)
