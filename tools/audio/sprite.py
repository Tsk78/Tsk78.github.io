#!/usr/bin/env python3
"""Pack the Kenney CC0 foley clips into one audio sprite for js/audio.js.

usage: python3 tools/audio/sprite.py <dir with the downloaded .ogg files> <out dir>
Writes foley.webm (Opus) and foley.m4a (AAC, for Safari) plus foley.json
(name -> [start, duration] in seconds). Each clip is made mono, trimmed of
leading silence, peak-normalised to -1 dBFS and followed by 0.12 s of silence.
Sources: see assets/audio/CREDITS.txt.
"""
import json, os, subprocess, sys, tempfile

CLIPS = (
    [f'footstep_grass_00{i}' for i in range(5)] + [f'footstep_concrete_00{i}' for i in range(5)] +
    [f'footstep_wood_00{i}' for i in range(5)] +
    ['Swords_swordSlide1', 'Swords_swordSlide2', 'Swords_swordSlide3', 'Woosh_woosh1', 'Woosh_woosh2', 'Woosh_woosh3',
     'knifeSlice', 'knifeSlice2', 'Swords_sword1', 'Swords_sword2', 'Swords_sword3',
     'Water_drip1', 'Water_drip2', 'Water_drip3', 'Water_drip4', 'cloth1', 'cloth2'])
NAME = {'footstep_grass': 'grass', 'footstep_concrete': 'stone', 'footstep_wood': 'wood', 'Swords_swordSlide': 'draw',
        'Woosh_woosh': 'swish', 'knifeSlice': 'cut', 'Swords_sword': 'ring', 'Water_drip': 'drip', 'cloth': 'cloth'}
SR, GAP = 48000, 0.12

def run(*a): return subprocess.run(a, check=True, capture_output=True, text=True)

def main(src, out):
    tmp = tempfile.mkdtemp()
    parts, table, t = [], {}, 0.0
    for i, c in enumerate(CLIPS):
        p = os.path.join(tmp, f'{i:02d}.wav')
        run('ffmpeg', '-y', '-i', os.path.join(src, c + '.ogg'), '-ac', '1', '-ar', str(SR),
            '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,loudnorm=I=-16:TP=-1:LRA=11,apad=pad_dur=%g' % GAP, p)
        d = float(run('ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p).stdout)
        base = c.rstrip('0123456789').rstrip('_')
        if base.endswith('_00'): base = base[:-3]
        key = NAME.get(base, NAME.get(base.rstrip('_'), c))
        table.setdefault(key, []).append([round(t, 4), round(d - GAP, 4)])
        parts.append(p); t += d
    lst = os.path.join(tmp, 'list.txt')
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
    whole = os.path.join(tmp, 'all.wav')
    run('ffmpeg', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', whole)
    os.makedirs(out, exist_ok=True)
    run('ffmpeg', '-y', '-i', whole, '-c:a', 'libopus', '-b:a', '48k', '-application', 'audio', os.path.join(out, 'foley.webm'))
    run('ffmpeg', '-y', '-i', whole, '-c:a', 'aac', '-b:a', '64k', os.path.join(out, 'foley.m4a'))
    json.dump(table, open(os.path.join(out, 'foley.json'), 'w'), separators=(',', ':'))
    print(json.dumps(table))

if __name__ == '__main__':
    main(*sys.argv[1:3])
