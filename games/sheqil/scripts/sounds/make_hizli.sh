#!/usr/bin/env bash
# Builds public/sounds/hizli/*.mp3 (the fast trial) from the Versilian Community Sample Library, CC0:
#   git clone --depth 1 --filter=blob:none --no-checkout https://github.com/sgossner/VCSL $SRC   (then check out the folders below)
#   scripts/sounds/make_hizli.sh $SRC
set -euo pipefail
SRC=${1:?folder of VCSL}
OUT=$(cd "$(dirname "$0")/../.." && pwd)/public/sounds/hizli
mkdir -p "$OUT"
S="$SRC/Idiophones/Struck Idiophones"
H="$SRC/Chordophones/Composite Chordophones/Concert Harp"

# in out seconds [low cut in Hz]: cut to the attack, fade out, bring the peak to -3 dB
enc() {
  local cut="silenceremove=start_periods=1:start_threshold=-34dB:start_silence=0.002" gain peak
  peak=$(ffmpeg -hide_banner -i "$1" -af "highpass=f=${4:-45},volumedetect" -f null - 2>&1 | sed -n 's/.*max_volume: \(.*\) dB/\1/p')
  gain=$(awk -v p="$peak" 'BEGIN{print -3-p}')
  local fade; fade=$(awk -v s="$3" 'BEGIN{print s*0.45}')
  ffmpeg -v error -y -i "$1" -af "highpass=f=${4:-45},volume=${gain}dB,$cut,atrim=end=$3,afade=t=out:st=$(awk -v s="$3" -v f="$fade" 'BEGIN{print s-f}'):d=$fade" -ac 1 -ar 44100 -c:a libmp3lame -b:a 80k "$OUT/$2.mp3"
}
M="$S/Marimba/Marimba_hit_Outrigger"
enc "${M}_C2_med_01.wav" marimba0 1.6; enc "${M}_G2_med_01.wav" marimba1 1.5; enc "${M}_B2_med_01.wav" marimba2 1.4
enc "${M}_F3_med_01.wav" marimba3 1.2; enc "${M}_C4_med_01.wav" marimba4 1.0; enc "${M}_G4_med_01.wav" marimba5 0.8
C="$S/Hand Chimes/sus"
enc "${C}_C4_r01_main.wav" chime0 1.8; enc "${C}_E5_r01_main.wav" chime1 1.5; enc "${C}_C6_r01_main.wav" chime2 1.2
V="$S/Vibraphone/Soft Mallets/Vibes_soft"
enc "${V}_A2_v2_rr1_Main.wav" vibes0 3.2; enc "${V}_E3_v2_rr1_Main.wav" vibes1 3.2; enc "${V}_D4_v2_rr1_Main.wav" vibes2 2.8
enc "$H/KSHarp_E3_mf1.wav" harp0 2.6; enc "$H/KSHarp_D4_mf1.wav" harp1 2.0; enc "$H/KSHarp_C5_mf1.wav" harp2 1.6
enc "$S/Slit Drum/LogDrumHi_MedM_v1_rr1_Sum.wav" log0 0.5; enc "$S/Slit Drum/LogDrumHi_MedM_v2_rr1_Sum.wav" log1 0.5
enc "$SRC/Membranophones/Struck Membranophones/Frame Drum/HDrumL_HitMuted_v3_rr1_Sum.wav" drum 0.6
enc "$S/Bell Tree/Stroke/BellTree_Stroke_10_Mid.wav" belltree 2.6
enc "$S/Shaker, Small/Mid_ShakerLowFaster_Down_rr1.wav" shaker0 0.2 2500; enc "$S/Shaker, Small/Mid_ShakerLowFaster_Up_rr1.wav" shaker1 0.12 2500
du -ch "$OUT"/*.mp3 | tail -1
