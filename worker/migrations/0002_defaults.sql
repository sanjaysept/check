-- Default owner profile used to personalise research. Editable later in settings.
INSERT INTO settings (key, value) VALUES ('profile', '"Real-time 3D environment artist and Unreal Engine developer. Uses Blender and Houdini; works on procedural environment creation. Interested in AI-assisted production pipelines, indie game development, interactive website development, and AI agents and automation. Primary GPU: NVIDIA RTX 5070 Ti with 16 GB VRAM. Prioritise production quality, performance, compatibility, workflow acceleration and practical usefulness."')
  ON CONFLICT (key) DO NOTHING;
INSERT INTO settings (key, value) VALUES ('watchlist', '["unreal engine","houdini","pcg","gguf","comfyui","webgpu"]')
  ON CONFLICT (key) DO NOTHING;
