# 3D Director Desk

Enable 3D Director Desk in "Settings → Plugins". Select "3D Director Desk" from "Extended Nodes & Tools" in the canvas bottom bar, then click "Open Director Desk" in the new node.

1. On the left, select a character, prop, or camera in "Scene Objects" and adjust its properties on the right. The center viewport switches between director view and camera view. On narrow screens, open the side panels with "Scene" and "Properties".
2. Select a camera or character, then click "Draw Path" under "Path" on the right. Drag from the start point in the viewport to draw, then release to save. Top view works well for ground movement; front and side views can be used for elevation. During preview or recording, the character turns along the route, alternates steps, and settles to a stop at the end. "Move Time" defaults to the duration of this drawing; increase it to move slower, decrease it to move faster. While redrawing, press Esc to cancel and keep the original path.
3. Click "Take Photo" at the bottom of the viewport, or take a photo from the selected camera. The image is added to the canvas and connected to the Director Desk node. "More Tools" can capture four-direction or twelve-direction screenshots.
4. Click "Record" to play all configured paths simultaneously from zero seconds, then click "Stop Recording". Without paths, you can also manually move the camera or adjust the scene. The silent video of the current framing is added to the canvas as a video node. Closing Director Desk during recording also ends recording and saves the video.
5. After connecting an image to the Director Desk node, click "Use Connected Image" under "Panorama Background" in the scene properties to set the background.
6. Closing from the upper-right corner (or pressing Esc) saves the scene and returns to the original canvas; reopening the same node lets you continue editing. Each Director Desk node saves its own scene.

In "Camera Layout" at the top of the Director Desk, choose "Orbit Target", enter the target object, distance, height relative to target, and number of cameras, then click "Add Cameras" after generating. Distance must be greater than zero, camera count must be a positive integer, and height may be negative. Existing cameras are kept, and the whole batch of new cameras can be undone in one step. Closing the layout panel or exiting the scene cancels unapplied results.

Built-in chat and external Agent Director Desk tools (read camera target, add orbit cameras) require opening the Director Desk first; if it is not open, you are prompted to open it.

Editor adapted from [3D Director Desk](https://github.com/jiguang132/storyai-3d-director-desk), using procedural characters. See the LICENSE in the package for source licensing.
