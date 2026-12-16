# 3D Panorama Node Guide

Place a panorama image in a rotatable view to see different directions of the scene.

## Add Panorama

After enabling the plugin, add a "3D Panorama" node from the canvas create menu.

- Upload a panorama image.
- Connect an image node to the panorama node to use the upstream image.
- Open the generation panel, select a configured image model, and describe the scene to generate a panorama image.

When uploading, an equirectangular panorama with a 2:1 aspect ratio is recommended; regular photos can be loaded but may appear stretched. AI generation always uses 2:1; just select the resolution and describe the scene content, and the system automatically adds the framing requirements needed for a panorama.

## View and Edit

Preview is shown by default and the node can be dragged directly. Double-click the node or click "Interact" in the toolbar to enter the panorama; drag the image to change orientation and scroll to adjust the view; double-click again or click "Move" to exit. In interactive mode, a grab bar appears at the top of the node for selecting and dragging the node.

Before generating, check the prompt, model, and parameters; generation uses the selected model. Existing canvas content is preserved after disabling the plugin and can be viewed again after re-enabling.
