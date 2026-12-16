#!/usr/bin/env bash
# Builds public/sounds/*.mp3 from Kenney's CC0 audio packs (kenney.nl).
# The packs are not kept in this repo; clone the Godot ports first:
#   git clone --depth 1 https://github.com/Calinou/kenney-interface-sounds  $SRC/ifs
#   git clone --depth 1 https://github.com/Boyquotes/kenney-impact-sounds-for-godot $SRC/imp
#   git clone --depth 1 https://github.com/Boyquotes/kenney-music-jingles-for-godot $SRC/jing
# then: scripts/sounds/make_sounds.sh $SRC
set -euo pipefail
SRC=${1:?source folder}
OUT=$(cd "$(dirname "$0")/../.." && pwd)/public/sounds
mkdir -p "$OUT"
IFS_=$SRC/ifs/addons/kenney_interface_sounds
IMP=$(echo "$SRC"/imp/addons/*)
JING="$SRC/jing/addons/kenney music jingles"

enc() { # in out [extra filters]
  local f="silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-55dB,areverse"
  [ -n "${3:-}" ] && f="$3,$f"
  ffmpeg -v error -y -i "$1" -af "$f" -ac 1 -ar 44100 -c:a libmp3lame -b:a 80k "$OUT/$2.mp3"
}

for i in 0 1 2 3 4; do enc "$IMP/impact_wood_light_00$i.ogg" "place$i"; done
enc "$IFS_/select_005.wav" select
enc "$IFS_/toggle_002.wav" rotate
enc "$IFS_/tick_002.wav" snap
enc "$IFS_/switch_005.wav" discard
enc "$IFS_/error_006.wav" invalid
# One steel-drum note (the last of a jingle); the game pitches it per region.
enc "$JING/Steel jingles/jingles_steel_10.ogg" note "atrim=start=0.365,afade=t=in:d=0.004"
enc "$JING/Pizzicato jingles/jingles_pizzi_10.ogg" quest
enc "$JING/Pizzicato jingles/jingles_pizzi_2.ogg" unlock
enc "$JING/Steel jingles/jingles_steel_10.ogg" fanfare
enc "$JING/Pizzicato jingles/jingles_pizzi_14.ogg" fail
ls -l "$OUT"
