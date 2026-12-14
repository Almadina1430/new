# SANAN HYPERDEPTH ENGINE

This upgrade adds a custom, dependency-free 3D interaction layer to SANAN EDU HUB.

Effects include:
- Perspective and pointer-driven tilt for selected learning cards and panels.
- Independent 3D depth layers for headings, icons, and images.
- Magnetic movement and depth response for buttons and navigation controls.
- Pointer-tracked light on card surfaces and the global page background.
- Animated aurora lighting and a subtle perspective grid floor.
- Touch-device fallbacks and reduced-motion support.

The engine uses CSS 3D transforms, the independent CSS rotate and translate properties, and a small DOM observer. It does not replace the React app, change routes, write to Supabase, or modify login, permissions, learning content, or uploads.

Mage UI reference:
https://github.com/ANUXR4G/Mage-UI