# Artwork

SilkChat's mascot is a panda, the intern mentioned on the sign-in page. She sits above the composer in
a new chat, and appears where the app has nothing else to show: signing in, a missing page, a crash,
an update, and the larger empty states. All of it lives in `public/artwork`.

Agents can't draw her. When new work adds a page or empty state that qualifies below, finish the
code with an icon or an existing scene, then tell the user which artwork would fit and give them
the filled-in prompt and the reference image to attach. They generate it; you check and convert it.

## Where she belongs

- **Full-page states** use a scene: a whole painting beside the message, in day and night versions.
- **Empty states with room for a picture** use a spot: the panda alone on a transparent background,
  above the existing text.
- **A new chat** has the puppet: the panda in layers, animated. It is the only place she moves.
- **One-line messages** get nothing. That covers the sidebar, menus, pickers, cards that only hold a
  line of text, and operator pages such as moderation. The chat search palette does get a small spot,
  because its results list already has the height for one.

Reuse a scene before asking for a new one. Anything that comes up empty because of a search or
filter uses `no-matches`.

## What exists

| File | Scene | Used by |
|---|---|---|
| `sign-in-day.jpg`, `sign-in-night.jpg` | In the hammock with her camera; asleep at night | Sign-in page |
| `404-day.webp`, `404-night.webp` | Shrugging, with binoculars and a map; a flashlight at night | `NotFoundPage` |
| `crash-day.webp`, `crash-night.webp` | Dazed on the grass, hammock rope snapped, camera cracked | `RecoveryPage` after a bug |
| `update-day.webp`, `update-night.webp` | Holding up a parcel | `RecoveryPage` on an outdated build |
| `no-images.webp` | Holding out a blank instant photo | Library with no images |
| `no-matches.webp` | Looking through binoculars | Library, Files, theme, and chat searches |
| `no-files.webp` | Peering into an empty cardboard box | Files, and the Library archive |
| `no-memories.webp` | Thinking, with a pencil and a blank notebook | Memory |
| `no-models.webp` | Holding up a plug in a tangle of colored cables | Custom LLMs and ComfyUI models |
| `usage-reset.webp` | Offering a gold ticket tied with a red bow | Golden Ticket in the reset notice picker |
| `mascot/*.webp` | Head and shoulders, cut into layers | `PandaMascot` in a new chat |

Scenes render through `StatusPage` (`src/components/status-page.tsx`) and spots through
`EmptyStateArtwork` (`src/components/empty-state-artwork.tsx`).

## The character

Attaching a reference image does most of the work. Use this to judge the result, or to describe her
when a generator drifts:

> A young giant panda with a large round head, small round ears and a plump body. Warm white fur and
> soft charcoal fur, never pure black. Drooping dark eye patches, round dark brown eyes with a small
> highlight, pink watercolor cheeks, a small black nose and short visible claws. She carries a silver
> and tan leather rangefinder camera, usually on a brown neck strap. Hand-drawn dark ink outlines
> with soft watercolor washes on lightly textured paper.

She is curious and earnest. When something goes wrong she is puzzled or dazed, never upset or hurt.

She has to stay the same from image to image. Backgrounds can vary, including the shade of the wash
and the size of the moon. Props should be real painted objects. A glowing arrow was tried for the
update scene and looked like an interface icon pasted into the painting.

## Scenes

Square, 2000×2000, as a day and night pair. Keep the panda and her props near the middle, because
the split layout crops the sides.

**Day.** Attach `update-day.webp`.

> Draw the same panda character from the reference image in a new scene. Scene: **[what she is doing,
> her expression, her props]**. Same soft watercolor style, line work and paper texture, with the
> same bamboo stalks on the left and right. Sage green watercolor wash to all four edges, with no
> white or gray paper showing. Natural daylight, no glow or magical light, no text. Square image,
> with the panda and props near the center.

**Night.** Attach the finished day image, plus `sign-in-night.jpg` for the sky.

> Repaint this exact scene at night. Deep navy watercolor sky to all four edges, a small crescent
> moon with a soft halo in the upper right, and small scattered stars. Cool moonlight on the panda
> and bamboo. Match the sky of the second reference image. Keep the composition, pose, expression
> and props exactly the same.

To change one thing in an image that otherwise works, ask for an edit that names what to remove,
what replaces it, and that everything else stays exactly as it is.

## Spots

Square, 2000×2000, on a transparent background, as PNG or WebP. One image covers both themes: the
charcoal fur and its faint light edge stay readable on dark backgrounds.

Attach `no-images.webp`, not a hammock scene, so the fur, line work and scale match the other spots.

> Draw the same panda character from the reference image in a new pose, on a fully transparent
> background. Scene: **[what she is doing, her expression, her props]**. Match the reference exactly
> in line work, watercolor washes, soft charcoal fur, opaque white fur and proportions. Keep the same
> small patch of grass under her, and draw her at the same scale in the frame. No frame, border,
> backdrop or text.

The scenes used so far:

- **`no-images`:** she sits on the ground holding out a blank instant photo, with her camera hanging
  around her neck
- **`no-matches`:** she sits and looks straight at the viewer through a pair of brown binoculars held
  up to her eyes, with her head tilted slightly, curious
- **`no-files`:** she sits beside an open, empty cardboard box, holding one flap and peering inside,
  puzzled
- **`no-memories`:** she sits with a blank open notebook on her lap, tapping a pencil against her chin
  and looking up, deep in thought
- **`no-models`:** she sits in a loose tangle of thick colored cables, holding up the plug at the end of
  one and looking at it, curious and a little puzzled
- **`usage-reset`:** she smiles at the viewer and offers a large gold raffle ticket with both paws.
  A red ribbon is tied around one end and her camera rests against her hip.

## The puppet

`src/components/panda-mascot.tsx` stacks painted cut-outs in an SVG and moves them with CSS. Layers can
move, rotate, scale, and fade, but not bend, so a new expression is another painted layer.

| Layer | What it is |
|---|---|
| `head` | Every pose's head, with the eyes painted out. The eyes are drawn in the component. |
| `body`, `paw` | The everyday pose. The paw and pencil sit in front of her chin. |
| `hiding-smile` | A smiling patch over her mouth, used when she is poked, listening or taking a photo |
| `incognito-body`, `incognito-hat`, `incognito-glasses`, `incognito-frown` | Incognito: trench coat, fedora, sunglasses and a frown. Her glare is drawn: heavy lids in the component, over the drawn eyes. |
| `photo-neck`, `photo-front` | Holding the camera up |
| `listening-body`, `listening-arm` | A paw behind her ear. The arm sits behind the head. |
| `costumes/*` | What she wears on particular days, from hats to whole outfits. [PANDA_CALENDAR.md](./PANDA_CALENDAR.md) says when. |

**Generating a pose.** Attach `docs/artwork/mascot-base.webp`, the full-size painting the layers come
from, and ask for an edit of it. `docs/artwork/mascot-incognito.webp` is the edit the incognito layers
came from, and `docs/artwork/costumes` has the ones the costumes came from.

> Edit this image. **[The new pose: what each paw does, what she holds, and which eye or part of her face
> it covers, by its side of the image]**. Remove the pencil and the notebook. Keep her head in exactly
> the same position, size and tilt, and keep her ears, nose, cheeks, legs and grass exactly as they are.
> Same ink line work, watercolor washes and soft charcoal fur, with clear dark outlines around her paws.
> Fully transparent background.

Be exact about positions. "The camera covers one eye" had her peering over the top of it. "The viewfinder
window sits directly in front of her eye on the left side of the image" worked.

**Cutting it.**

- Compare it with the base first. When her head hasn't moved, pieces of the two paintings can be mixed
  freely.
- Keep the one shared `head`, even if she turned it in the new painting, and tilt that instead. Fading
  between two heads doubles her face for a few frames.
- Trace each moving part along its ink outline, and paint fur in behind it wherever the movement could
  open a gap.
- Things she wears, such as a hat or glasses, can be cut from where the edit differs from the base. Stop
  where the two match again, so the layer ends on the same fur as the head under it and leaves no seam.
  That keeps a hat's shadow on her forehead. Leave out her painted eyes, and any thin strokes left
  along her outline.
- Nano Banana keeps her head on the same pixels as the base, even at 1024px. A costume can then be cut as
  whatever differs from the base by more than its noise, about 26 of 255 in any channel. Fill the small holes
  and drop the stray strokes.
- Export at half size as WebP. Positions in the component are the painting's pixels minus (220, 290).

Her looks on particular days, such as the bloodshot eyes on 4/20, are drawn in the component too.
[PANDA_CALENDAR.md](./PANDA_CALENDAR.md) covers them.

**Animating it.**

- Check it at 128px, its real size, in both themes. Small changes such as closed eyes barely show there.
  A changed outline does. On screens 620px tall or less, such as a phone with its keyboard up, she
  shows only her head at 56px, so check the pose there too.
- Change bodies one at a time: the new one covers the old, then the old one fades.
- Look at frames from the middle of each movement, in both directions, not only the finished poses.

## Adding an image

1. Check it on the light and dark theme backgrounds at the size it will be shown. For a spot, also
   check that the white fur is opaque. Image viewers that ignore transparency show colored specks
   around her; they are nearly invisible pixels and step 2 removes them.
2. Convert it with `sharp`, which is already a dependency:
   - **Scene:** resize to 1600×1600, WebP quality 78. Don't trim the edges.
   - **Spot:** set pixels with alpha 10 or lower to fully transparent, crop to 1680×1540 from
     (160, 290), resize to 960 wide, WebP quality 80. Every spot uses the same crop so she stays the
     same size between states. If a new one doesn't fit inside it, regenerate it at the reference's
     scale.
3. Name it for the state it stands for (`no-files`), with `-day` and `-night` for scenes.
4. Add it to `StatusPage` or `EmptyStateArtwork` and to the table above.

Keep existing file names stable. A tab left open across a deploy still asks for them, and the crash
page has to work in exactly that tab.
