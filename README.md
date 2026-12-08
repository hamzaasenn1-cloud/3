# MORPH COMMONS — a plaza that reshapes itself

First-person architectural walkthrough at **1:70** for the *Parametric Proto-Twin* brief.
One public HTTPS link opens on a desktop computer and in **Meta Quest 3 Browser**. It needs no backend, no build and no server installation.

A utopian public plaza made of about 800 hexagonal pins. Seats, tables, terraces and shade caps rise where people gather and follow the sun. The digital-twin control panel exposes the parameters Density / Response / Memory, the states IDLE · ACTIVE · INTENSIVE · RECOVERY, the energy budget and a capacity limit of 50. It also has Balanced / Extreme / Failure scenarios, the last with jammed pins, a sensor blind spot and low energy. You place visitor groups yourself (Few 2 / Medium 5 / Many 10) by clicking on the plaza.

## Publish on GitHub Pages
1. Create a new public repository and upload **everything in this folder**: `index.html`, `.nojekyll`, `css/`, `js/`.
2. Go to **Settings → Pages → Source: Deploy from a branch → main / (root) → Save**.
3. After about 1 minute the link is `https://<username>.github.io/<repo>/`.

## Desktop
- **Start with webcam hands** uses MediaPipe hand tracking. A pinch is a click, an open palm walks, a fist switches Model ⇄ Walk. **Start with mouse** is the alternative.
- `M` switches Model 1:70 ⇄ Walk 1:1 · `WASD` / arrow keys walk · drag the mouse to look · `V` voice (hold) · `H` help · `F` fullscreen
- T / Y / U then click on the plaza to place Few / Medium / Many · C clears · 1 / 2 / 3 load the scenarios · K changes the time · N / B / J raise Density / Response / Memory

## Meta Quest 3
Open the same link in Quest Browser and press **Enter VR**. WebXR hand tracking starts with the immersive session.
- Pinch to select · turn your palm up for the wrist menu · poke buttons and keys with your index finger · controller sticks also work.

## Files
`index.html` (intro + HUD) · `js/main.js` (this project) · `js/core/` (shared engine: XR, webcam hands, panels, sound) · `css/core.css`.
three.js r170 and MediaPipe Tasks Vision are loaded from the jsDelivr CDN.

## Troubleshooting
- Old version on screen → hard refresh with **Ctrl+Shift+R**.
- Camera or mic does not start → the page must be opened over **https** (GitHub Pages does this) and the permission must be allowed.
- No Enter VR button → use Quest Browser over https. A desktop browser without a headset shows mouse/webcam mode only.
