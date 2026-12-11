"""Uso: python armar.py <salida.mp4> [carpeta con slideNN.png y vozNN.wav]. Arma el video: cada diapositiva con su narración, zoom lento, fundidos y un acorde de fondo suave."""
import subprocess, sys, wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pylib"))  # imageio-ffmpeg instalado en la carpeta temporal
import imageio_ffmpeg

FF = imageio_ffmpeg.get_ffmpeg_exe()
D = Path(sys.argv[2]).resolve() if len(sys.argv) > 2 else Path(__file__).resolve().parent
OUT = Path(sys.argv[1])
N = len(list(D.glob("voz*.wav")))
FPS, LEAD, TAIL, FADE = 30, 0.6, 0.9, 0.45


def run(args):
    r = subprocess.run([FF, "-y", "-loglevel", "error", *args], capture_output=True, text=True)
    if r.returncode: raise SystemExit(r.stderr)


clips = []
for i in range(1, N + 1):
    with wave.open(str(D / f"voz{i:02d}.wav")) as w: dur = w.getnframes() / w.getframerate()
    total = LEAD + dur + TAIL; n = int(total * FPS)
    clip = D / f"clip{i:02d}.mp4"
    zoom = f"zoompan=z='1+0.045*on/{n}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={n}:s=1920x1080:fps={FPS}"
    vf = f"scale=3840:-1,{zoom},fade=t=in:st=0:d={FADE},fade=t=out:st={total - FADE:.3f}:d={FADE},format=yuv420p"
    af = f"adelay={int(LEAD * 1000)}|{int(LEAD * 1000)},apad,atrim=0:{total:.3f},aformat=sample_rates=48000:channel_layouts=stereo"
    run(["-loop", "1", "-i", str(D / f"slide{i:02d}.png"), "-i", str(D / f"voz{i:02d}.wav"), "-vf", vf, "-af", af,
         "-t", f"{total:.3f}", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-c:a", "aac", "-b:a", "192k", str(clip)])
    clips.append((clip, total)); print(f"diapositiva {i}: {total:.1f} s")

(D / "lista.txt").write_text("".join(f"file '{c.as_posix()}'\n" for c, _ in clips), encoding="utf-8")
voice = D / "narrado.mp4"
run(["-f", "concat", "-safe", "0", "-i", str(D / "lista.txt"), "-c", "copy", str(voice)])
length = sum(t for _, t in clips)
# Acorde de fondo suave (Do mayor con novena), con pulsación lenta, a volumen bajo, con entrada y salida graduales
pad = ("aevalsrc='0.5*(sin(2*PI*130.81*t)+0.7*sin(2*PI*196*t)+0.6*sin(2*PI*261.63*t)+0.4*sin(2*PI*329.63*t)+0.3*sin(2*PI*293.66*t))"
       f"*(0.75+0.25*sin(2*PI*0.12*t))':s=48000:d={length:.2f}")
run(["-i", str(voice), "-f", "lavfi", "-i", pad, "-filter_complex",
     f"[1:a]lowpass=f=900,volume=0.035,afade=t=in:d=3,afade=t=out:st={length - 4:.2f}:d=4,aformat=channel_layouts=stereo[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]",
     "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(D / "mezcla.mp4")])
run(["-i", str(D / "mezcla.mp4"), "-c:v", "copy", "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(OUT)])
print(f"{OUT} · {length:.0f} s")
