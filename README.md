# quartz-ridge-lab
Quartz Ridge lab

## Harbor Dark

An original open-city crime game built from voxels, which runs in the browser. Mara Quill, a lineworker, comes home to Port Calder six years after an eleven-minute blackout killed nine people, and finds out who was paid for it. The city, the cast, the story, the guns, the cars and the music were all made for this game.

- Eight story missions with checkpoints, two decisions that matter and two endings
- Nine weapons with their own recoil, handling, sound and upgrades
- Cars that dent, lose tyres and burn, walls that break, and power that goes out district by district
- Police with five levels of Heat, courier runs, listener tips, a shop, a garage and twelve hidden fuses

### Play

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `npm run build` writes the whole game to one file, `dist/index.html`, which opens with a double click and needs no server or connection.

It needs a browser with WebGL 2, such as a current Chrome, Edge, Firefox or Safari. Quality starts on Auto, which lowers the resolution when frames run late and turns shadows off if that is not enough. Low, Medium and High are in Settings.

### Controls

| Action | Keyboard and mouse | Gamepad |
| --- | --- | --- |
| Move, look | W A S D, mouse | Sticks |
| Run | Shift | L3 |
| Jump, climb | Space | A |
| Roll | Space while aiming | A while aiming |
| Crouch | C | B |
| Aim, fire | Right mouse, left mouse | LT, RT |
| Reload | R | X |
| Weapon wheel | Hold Tab | Hold LB |
| Use | E | X |
| Get in or out of a car | F | Y |
| Drive | W S and A D, Space for the handbrake | RT, LT and left stick, A |
| First person | V | D-pad up |
| Radio | T | D-pad right |
| Map | M | View |
| Pause | Esc or P | Menu |

The full list is under Controls in the menu. Progress is saved in the browser at every checkpoint.

### Development

`npm test` plays the whole story from start to finish with a scripted player, along with tests for driving, combat, police and side jobs. `npm run typecheck` checks the types.

| Folder | Contents |
| --- | --- |
| `src/voxel` | Voxel models and the mesher that merges faces |
| `src/gfx` | Renderer and shaders |
| `src/world` | City plan, buildings, props, sky |
| `src/game` | Rules: player, guns, cars, traffic, police, missions |
| `src/ui` | HUD, map and menus |
