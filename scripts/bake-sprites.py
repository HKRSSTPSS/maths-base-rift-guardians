"""Bake the real low-poly 3D meshes into a transparent, antialiased sprite atlas.

All geometry, colours and animation pivots originate in arena-models.js. The
software browser renderer uses these same characters without requiring WebGL.
"""
import json
import math
import pathlib
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


ROOT = pathlib.Path(__file__).resolve().parents[1]
ASSETS = ROOT / "dist" / "assets"
MODELS = json.loads(subprocess.check_output(["node", str(ROOT / "scripts" / "export-models.mjs")]))
SS = 2
TILT = math.radians(55)
S, C = math.sin(TILT), math.cos(TILT)
SUN = np.array([-0.45, 0.84, 0.45], dtype=np.float32)
SUN /= np.linalg.norm(SUN)
RIM = np.array([0.65, 0.42, -0.78], dtype=np.float32)
RIM /= np.linalg.norm(RIM)


def posed(data, yaw, phase):
    a = np.array(data, dtype=np.float32).reshape(-1, 12)
    p = a[:, :3].copy()
    n = a[:, 3:6].copy()
    color = a[:, 6:9]
    part = a[:, 9]
    sign = np.where((part < 1.5) | ((part > 3.5) & (part < 4.5)), 1, -1)
    theta = np.where(part > 0.5, math.sin(phase) * sign * np.where(part < 2.5, 0.56, 0.40), 0)
    ct, st = np.cos(theta), np.sin(theta)
    py, pz = p[:, 1].copy() - a[:, 10], p[:, 2].copy() - a[:, 11]
    p[:, 1], p[:, 2] = ct * py - st * pz + a[:, 10], st * py + ct * pz + a[:, 11]
    ny, nz = n[:, 1].copy(), n[:, 2].copy()
    n[:, 1], n[:, 2] = ct * ny - st * nz, st * ny + ct * nz
    if np.any(part > 0):
        p[:, 1] += abs(math.sin(phase)) * 0.026
    cy, sy = math.cos(yaw), math.sin(yaw)
    x, z = p[:, 0].copy(), p[:, 2].copy()
    p[:, 0], p[:, 2] = cy * x + sy * z, -sy * x + cy * z
    nx, nz = n[:, 0].copy(), n[:, 2].copy()
    n[:, 0], n[:, 2] = cy * nx + sy * nz, -sy * nx + cy * nz
    n /= np.maximum(1e-6, np.linalg.norm(n, axis=1, keepdims=True))
    light = .67 + .46 * np.maximum(0, n @ SUN) + .07 * np.maximum(0, n[:, 1])
    colors = np.clip(color * light[:, None] + np.maximum(0, n @ RIM)[:, None] * np.array([.075, .09, .11]), 0, 1)
    return p, colors


def raster(data, yaw, phase, w, h, scale, anchor, shadow_radius):
    p, colors = posed(data, yaw, phase)
    W, H = w * SS, h * SS
    sc = scale * SS
    ax, ay = anchor[0] * SS, anchor[1] * SS
    pts = np.empty((len(p), 3), dtype=np.float32)
    pts[:, 0] = ax + p[:, 0] * sc
    pts[:, 1] = ay - (C * p[:, 1] - S * p[:, 2]) * sc
    pts[:, 2] = S * p[:, 1] + C * p[:, 2]
    image = np.zeros((H, W, 4), dtype=np.uint8)
    depth = np.full((H, W), -np.inf, dtype=np.float32)
    for j in range(0, len(pts), 3):
        t = pts[j:j+3]
        x0, y0, z0 = t[0]
        x1, y1, z1 = t[1]
        x2, y2, z2 = t[2]
        xmin, xmax = max(0, math.floor(min(x0, x1, x2))), min(W-1, math.ceil(max(x0, x1, x2)))
        ymin, ymax = max(0, math.floor(min(y0, y1, y2))), min(H-1, math.ceil(max(y0, y1, y2)))
        if xmin > xmax or ymin > ymax:
            continue
        denom = (y1-y2)*(x0-x2) + (x2-x1)*(y0-y2)
        if abs(denom) < 1e-6:
            continue
        yy, xx = np.mgrid[ymin:ymax+1, xmin:xmax+1]
        xx = xx + .5
        yy = yy + .5
        a = ((y1-y2)*(xx-x2)+(x2-x1)*(yy-y2))/denom
        b = ((y2-y0)*(xx-x2)+(x0-x2)*(yy-y2))/denom
        c = 1-a-b
        z = a*z0 + b*z1 + c*z2
        subdepth = depth[ymin:ymax+1, xmin:xmax+1]
        mask = (a >= -.0001) & (b >= -.0001) & (c >= -.0001) & (z > subdepth)
        if np.any(mask):
            subdepth[mask] = z[mask]
            arr = image[ymin:ymax+1, xmin:xmax+1]
            arr[mask] = [*np.round(colors[j:j+3].mean(axis=0)*255).astype(np.uint8), 255]
    mesh = Image.fromarray(image, "RGBA")
    under = Image.new("RGBA", (W, H))
    shadow = Image.new("L", (W, H))
    draw = ImageDraw.Draw(shadow)
    rx, ry = shadow_radius[0]*sc, shadow_radius[1]*sc
    dx, dy = .10*sc, -.025*sc
    draw.ellipse((ax-rx+dx, ay-ry+dy, ax+rx+dx, ay+ry+dy), fill=108)
    shadow = shadow.filter(ImageFilter.GaussianBlur(1.7*SS))
    dark = Image.new("RGBA", (W, H), (25, 32, 48, 0)); dark.putalpha(shadow)
    under.alpha_composite(dark)
    # Antialias and a restrained dark silhouette keep the figures legible at crowd scale.
    edge_alpha = mesh.getchannel("A").filter(ImageFilter.MaxFilter(3)).point(lambda x: int(x*.48))
    edge = Image.new("RGBA", (W, H), (32, 24, 35, 0)); edge.putalpha(edge_alpha)
    under.alpha_composite(edge)
    under.alpha_composite(mesh)
    return under.resize((w, h), Image.Resampling.LANCZOS)


def make_atlas(side):
    w, h, cols, rows = 96, 112, 8, 16
    atlas = Image.new("RGBA", (w*cols, h*rows))
    for frame in range(rows):
        phase = frame/rows*math.tau
        for facing in range(cols):
            yaw = facing/cols*math.tau
            image = raster(MODELS[side], yaw, phase, w, h, 106, (48, 82), (.30, .14))
            atlas.paste(image, (facing*w, frame*h))
    atlas.save(ASSETS/f"{side}-3d-atlas.webp", "WEBP", lossless=True, method=5)
    make_mipmaps(side, atlas)
    # An actual in-game standing pose for visual QA and potential UI badges.
    raster(MODELS[side], math.pi*.83, 0, 192, 224, 212, (96, 164), (.30, .14)).save(ASSETS/f"{side}-3d-preview.webp", "WEBP", lossless=True)

def make_mipmaps(side, atlas):
    """Downsample each pose separately; no sampling between adjacent poses."""
    for suffix, width, height in (("small", 24, 28), ("medium", 48, 56)):
        small = Image.new("RGBA", (8 * width, 16 * height))
        for row in range(16):
            for col in range(8):
                cell = atlas.crop((col * 96, row * 112, (col + 1) * 96, (row + 1) * 112))
                small.paste(cell.resize((width, height), Image.Resampling.LANCZOS), (col * width, row * height))
        small.save(ASSETS / f"{side}-3d-atlas-{suffix}.webp", "WEBP", lossless=True, method=5)

if __name__ == "__main__":
    import sys
    if "--mipmaps-only" in sys.argv:
        for side in ("guardian", "glitch"):
            with Image.open(ASSETS/f"{side}-3d-atlas.webp") as atlas:
                make_mipmaps(side, atlas.convert("RGBA"))
    else:
        make_atlas("guardian")
        make_atlas("glitch")
        raster(MODELS["generator"], 0, 0, 192, 192, 76, (96, 142), (.80, .43)).save(ASSETS/"generator-3d.webp", "WEBP", lossless=True)
    print("Prepared 8-direction, 16-frame character atlases at three resolutions.")
