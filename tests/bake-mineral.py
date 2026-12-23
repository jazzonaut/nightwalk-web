"""Blender 5.3, background. Generate a seamless linear material field for the city kit."""
from pathlib import Path
import bpy
import numpy as np

size = 2048
rng = np.random.default_rng(7325)


def field(nx, ny):
    """Sample a wrapped smooth noise octave with independent grain directions."""
    noise = rng.normal(size=(ny, nx)).astype(np.float32)
    def interpolate(a, n):
        p = np.arange(size,dtype=np.float32)*n/size
        i = p.astype(int)
        f = (p-i).astype(np.float32)
        f = f*f*(3-2*f)
        return a[:,i]*(1-f)+a[:,(i+1)%n]*f
    return interpolate(interpolate(noise,nx).T,ny).T


# Shallow grain, pitting, rain tracks and eroded hairline veins.
stone = sum(field(n,n)*weight for n,weight in [(8,.48),(16,.24),(43,.146),(127,.091),(478,.075),(1024,.037)])
grit = field(1950,1950)
tracks = field(487,19)
pits = np.maximum(0,field(720,720)-1.48)
vein = np.exp(-np.abs(stone)*29)
height = stone+.009*grit-.084*pits-.052*vein+.014*tracks
slopes = [(np.roll(height,1,k)-np.roll(height,-1,k))*2.2 for k in (1,0)]
norm = np.sqrt(1+sum(v*v for v in slopes))
rough = .56+.2*stone+.036*grit+.144*pits+.046*tracks
cavity = 1-.34*pits-.25*vein-.12*np.maximum(0,-stone)
data = np.stack([.5+.5*slopes[0]/norm,.5+.5*slopes[1]/norm,rough,cavity],axis=-1)
tex=bpy.data.images.new("Mineral",width=size,height=size,alpha=True)
tex.colorspace_settings.name='Non-Color'
tex.alpha_mode='CHANNEL_PACKED'
tex.pixels.foreach_set(np.clip(data,0,1).astype(np.float32).reshape(-1))
tex.file_format='WEBP'
tex.filepath_raw=str(Path(__file__).resolve().parents[1]/'src/render/textures/mineral.webp')
tex.save()
