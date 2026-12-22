#!/bin/zsh
# Makes every picture of the site: zsh make.sh <folder for the large files> [samples]. See README.md.
set -e
here=${0:a:h}; out=${1:?where to put the large files}; samples=${2:-64}; mkdir -p $out
blender=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
one() { [[ -s $out/$1.png ]] || $blender -b --factory-startup -P $here/snow.py -- $out/$1.png --samples $samples ${@:2} > $out/$1.log 2>&1; echo "$1 $(grep -o 'Error.*' $out/$1.log | head -1)"; }
# The prints with a light are the ones on the way back from the answer. src/snow/story.ts asks foottrace for the same ones, and a test compares them.
evening=1,3; night=0,1,2,3; both=1,3,5,6,7,8
jobs=()
for light in day night; do
  for shape size walk in "" 2560x1530 2240x3232 "-tall --tall" 1170x2200 780x2840; do
    tall=(${=shape}); name=$light${tall[1]}; more=(--light $light ${tall[2]})
    jobs+=("start-$name --scene start $more --size $size" "start-$name-plain --scene start $more --size $size --plain")
    jobs+=("walk-$name --scene walk $more --size $walk" "walk-$name-lit --scene walk $more --size $walk --lit $both")
  done
  jobs+=("open-$light --scene open --light $light --size 1560x1196" "open-$light-lit --scene open --light $light --size 1560x1196 --lit $evening")
  jobs+=("marked-$light --scene marked --light $light --size 1560x1196" "marked-$light-lit --scene marked --light $light --size 1560x1196 --lit $night")
  jobs+=("one-$light --scene one --light $light --size 1560x1196")
  row="--scene row --light $light --size 1600x400"
  jobs+=("row-$light $row" "row-$light-lit $row --lit 0,1,2,3,4" "row-$light-plain $row --plain")
done
# two at a time: each one needs a few gigabytes
for a b in $jobs; do one ${=a} & one ${=b} & wait; done
