# Artwork

SilkChat's mascot is a panda, the intern mentioned on the sign-in page. He appears where the app
has nothing else to show: signing in, a missing page, a crash, an update, and the larger empty
states. All of it lives in `public/artwork`.

Agents can't draw him. When new work adds a page or empty state that qualifies below, finish the
code with an icon or an existing scene, then tell the user which artwork would fit and give them
the filled-in prompt and the reference image to attach. They generate it; you check and convert it.

## Where he belongs

- **Full-page states** use a scene: a whole painting beside the message, in day and night versions.
- **Empty states with room for a picture** use a spot: the panda alone on a transparent background,
  above the existing text.
- **One-line messages** get nothing. That covers the sidebar, menus, pickers, cards that only hold a
  line of text, and operator pages such as moderation. The chat search palette does get a small spot,
  because its results list already has the height for one.

Reuse a scene before asking for a new one. Anything that comes up empty because of a search or
filter uses `no-matches`.

## What exists

| File | Scene | Used by |
|---|---|---|
| `sign-in-day.jpg`, `sign-in-night.jpg` | In the hammock with his camera; asleep at night | Sign-in page |
| `404-day.webp`, `404-night.webp` | Shrugging, with binoculars and a map; a flashlight at night | `NotFoundPage` |
| `crash-day.webp`, `crash-night.webp` | Dazed on the grass, hammock rope snapped, camera cracked | `RecoveryPage` after a bug |
| `update-day.webp`, `update-night.webp` | Holding up a parcel | `RecoveryPage` on an outdated build |
| `no-images.webp` | Holding out a blank instant photo | Library with no images |
| `no-matches.webp` | Looking through binoculars | Library, Files, theme, and chat searches |
| `no-files.webp` | Peering into an empty cardboard box | Files, and the Library archive |
| `no-memories.webp` | Thinking, with a pencil and a blank notebook | Memory |

Scenes render through `StatusPage` (`src/components/status-page.tsx`) and spots through
`EmptyStateArtwork` (`src/components/empty-state-artwork.tsx`).

## The character

Attaching a reference image does most of the work. Use this to judge the result, or to describe him
when a generator drifts:

> A young giant panda with a large round head, small round ears and a plump body. Warm white fur and
> soft charcoal fur, never pure black. Drooping dark eye patches, round dark brown eyes with a small
> highlight, pink watercolor cheeks, a small black nose and short visible claws. He carries a silver
> and tan leather rangefinder camera, usually on a brown neck strap. Hand-drawn dark ink outlines
> with soft watercolor washes on lightly textured paper.

He is curious and earnest. When something goes wrong he is puzzled or dazed, never upset or hurt.

He has to stay the same from image to image. Backgrounds can vary, including the shade of the wash
and the size of the moon. Props should be real painted objects. A glowing arrow was tried for the
update scene and looked like an interface icon pasted into the painting.

## Scenes

Square, 2000×2000, as a day and night pair. Keep the panda and his props near the middle, because
the split layout crops the sides.

**Day.** Attach `update-day.webp`.

> Draw the same panda character from the reference image in a new scene. Scene: **[what he is doing,
> his expression, his props]**. Same soft watercolor style, line work and paper texture, with the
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
> background. Scene: **[what he is doing, his expression, his props]**. Match the reference exactly
> in line work, watercolor washes, soft charcoal fur, opaque white fur and proportions. Keep the same
> small patch of grass under him, and draw him at the same scale in the frame. No frame, border,
> backdrop or text.

The scenes used so far:

- **`no-images`:** he sits on the ground holding out a blank instant photo, with his camera hanging
  around his neck
- **`no-matches`:** he sits and looks straight at the viewer through a pair of brown binoculars held
  up to his eyes, with his head tilted slightly, curious
- **`no-files`:** he sits beside an open, empty cardboard box, holding one flap and peering inside,
  puzzled
- **`no-memories`:** he sits with a blank open notebook on his lap, tapping a pencil against his chin
  and looking up, deep in thought

## Adding an image

1. Check it on the light and dark theme backgrounds at the size it will be shown. For a spot, also
   check that the white fur is opaque. Image viewers that ignore transparency show colored specks
   around him; they are nearly invisible pixels and step 2 removes them.
2. Convert it with `sharp`, which is already a dependency:
   - **Scene:** resize to 1600×1600, WebP quality 78. Don't trim the edges.
   - **Spot:** set pixels with alpha 10 or lower to fully transparent, crop to 1680×1540 from
     (160, 290), resize to 960 wide, WebP quality 80. Every spot uses the same crop so he stays the
     same size between states. If a new one doesn't fit inside it, regenerate it at the reference's
     scale.
3. Name it for the state it stands for (`no-files`), with `-day` and `-night` for scenes.
4. Add it to `StatusPage` or `EmptyStateArtwork` and to the table above.

Keep existing file names stable. A tab left open across a deploy still asks for them, and the crash
page has to work in exactly that tab.
