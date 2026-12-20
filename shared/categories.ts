// The fourteen fixed RELAY volumes. Ids are stable; they key every table.
export interface CategoryDef {
  id: string;
  num: number;
  name: string;
  short: string;
  scope: string;
  /** Lower-case keywords used to route feed items and score relevance. */
  keywords: string[];
}

export const CATEGORIES: CategoryDef[] = [
  { id: '3d-art', num: 1, name: '3D art and technology', short: '3D art',
    scope: 'Blender, Houdini, Substance, procedural workflows, materials, environment art, photogrammetry, vegetation and 3D asset creation.',
    keywords: ['blender', 'houdini', 'substance', 'procedural', 'material', 'materialx', 'usd', 'openusd', 'photogrammetry', 'gaussian splat', 'splatting', 'vegetation', 'environment art', 'texturing', 'sculpt', 'geometry nodes', 'speedtree', 'quixel', 'megascans', 'colmap'] },
  { id: 'game-dev', num: 2, name: 'Game development', short: 'Game dev',
    scope: 'Unreal Engine, Unity, Godot, PCG, Nanite, rendering, optimization, shaders and development tools.',
    keywords: ['unreal', 'ue5', 'unity', 'godot', 'pcg', 'nanite', 'lumen', 'bevy', 'game engine', 'rendering', 'shader', 'optimization', 'profiling', 'gameplay'] },
  { id: 'llm', num: 3, name: 'Large language models', short: 'LLMs',
    scope: 'New frontier models, benchmarks, reasoning, capabilities, context windows, pricing and APIs.',
    keywords: ['llm', 'language model', 'frontier model', 'benchmark', 'reasoning', 'context window', 'tokens', 'pricing', 'api', 'gpt', 'claude', 'gemini', 'opus', 'sonnet', 'haiku', 'fable'] },
  { id: 'agents', num: 4, name: 'AI assistants and agents', short: 'Agents',
    scope: 'Claude, ChatGPT, Grok, Gemini, Codex, autonomous agents, MCP and newly emerging assistants.',
    keywords: ['agent', 'assistant', 'claude code', 'chatgpt', 'grok', 'codex', 'gemini cli', 'mcp', 'model context protocol', 'computer use', 'autonomous'] },
  { id: 'open-models', num: 5, name: 'Open-source and open-weight models', short: 'Open models',
    scope: 'Hugging Face releases, GitHub projects, local AI, quantization, inference optimization and VRAM requirements.',
    keywords: ['open-weight', 'open weight', 'open source model', 'hugging face', 'gguf', 'quantization', 'quantized', 'llama.cpp', 'ollama', 'vllm', 'local ai', 'vram', 'inference', 'transformers', 'mlx', 'exl2', 'awq'] },
  { id: 'ai-video-editing', num: 6, name: 'AI video editing', short: 'Video editing',
    scope: 'Automated editing, B-roll, captions, audio cleanup, post-production and intelligent editing workflows.',
    keywords: ['video editing', 'b-roll', 'captions', 'subtitles', 'transcription', 'whisper', 'audio cleanup', 'denoise', 'post-production', 'resolve', 'premiere', 'descript', 'editing workflow'] },
  { id: 'gen-image', num: 7, name: 'Generative image AI', short: 'Image AI',
    scope: 'Image generation, image editing, controllability, consistency, upscaling and emerging image models.',
    keywords: ['image generation', 'text-to-image', 'diffusion', 'diffusers', 'flux', 'stable diffusion', 'sdxl', 'upscal', 'inpaint', 'controlnet', 'lora', 'image editing', 'image model'] },
  { id: 'gen-video', num: 8, name: 'Generative video AI', short: 'Video AI',
    scope: 'Video generation, character consistency, cinematic control, motion transfer and animation.',
    keywords: ['video generation', 'text-to-video', 'image-to-video', 'veo', 'sora', 'kling', 'runway', 'ltx', 'wan', 'hunyuanvideo', 'motion transfer', 'character consistency', 'video model'] },
  { id: 'comfyui', num: 9, name: 'ComfyUI', short: 'ComfyUI',
    scope: 'New nodes, custom workflows, model support, performance improvements and compatibility.',
    keywords: ['comfyui', 'comfy', 'custom node', 'workflow'] },
  { id: 'higgsfield', num: 10, name: 'Higgsfield', short: 'Higgsfield',
    scope: 'New features, models, creative workflows, cinematic capabilities and platform updates.',
    keywords: ['higgsfield'] },
  { id: 'ai-backend', num: 11, name: 'AI backend and data engineering', short: 'AI backend',
    scope: 'AI for large datasets, database engineering, SQL, ETL, retrieval systems, backend automation, data processing and complex infrastructure.',
    keywords: ['database', 'sql', 'etl', 'retrieval', 'rag', 'vector', 'pgvector', 'duckdb', 'postgres', 'data pipeline', 'embedding', 'backend', 'infrastructure', 'langgraph', 'llamaindex'] },
  { id: 'motion-design', num: 12, name: 'AI motion design', short: 'Motion design',
    scope: 'Motion graphics using Claude, ChatGPT, Remotion, procedural animation, generative typography and emerging motion design tools.',
    keywords: ['motion design', 'motion graphics', 'remotion', 'after effects', 'rive', 'lottie', 'procedural animation', 'generative typography', 'kinetic type'] },
  { id: 'frontend', num: 13, name: 'Interactive frontend development', short: 'Frontend',
    scope: 'Three.js, WebGPU, WebGL, GSAP, creative coding, interactive websites, shaders, new design tools and exceptional experimental web experiences.',
    keywords: ['three.js', 'threejs', 'webgpu', 'webgl', 'gsap', 'creative coding', 'shader', 'react-three-fiber', 'r3f', 'tsl', 'interactive website', 'css', 'safari', 'webkit'] },
  { id: 'radar', num: 14, name: 'Emerging technology radar', short: 'Radar',
    scope: 'Significant new tools, research, startups and technical breakthroughs that do not fit any existing category.',
    keywords: [] },
];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as [string, ...string[]];
export const categoryById = (id: string): CategoryDef | undefined => CATEGORIES.find((c) => c.id === id);
