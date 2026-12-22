# The pictures of the snow

`snow.py` makes every picture with [Blender](https://www.blender.org/) 5.2: the snow, the tracks and the poles are
computed, and nothing is drawn by hand. It also says where each track stands in the picture, so the page can put its
words there.

```bash
zsh pictures/make.sh /tmp/snow      # the large pictures; the ones that are there already are kept
node pictures/pack.mjs /tmp/snow    # the small files of the site, and src/snow/spots.json
```

- By day and by night there is one picture each. The page loads only the one that it shows.
- Amber means one thing: this track is on the way back to an answer. Which tracks these are comes from foottrace, and a
  test compares `make.sh` with it.
- `plain` is the same snow without tracks. The page uncovers the tracks over it, one after the other.
- `public/card.jpg` is the picture for links in messages and feeds: the top of the home page at 1200 × 630, without the menu.
