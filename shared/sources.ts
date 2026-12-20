// Research source registry. `fetch` says how the free feed collector reads it:
//   atom / rss  - parsed directly by the Worker's daily collector
//   routine     - no machine-readable feed; only the Claude research task reads it
// `tested` records the last time this registry entry was checked by a human or
// build session and the outcome; live health is tracked per run in D1.
import type { CategoryId, Reliability, SourceKind } from './schema.ts';

export interface SourceDef {
  id: string;
  name: string;
  homepage: string;
  feedUrl: string | null;
  fetch: 'atom' | 'rss' | 'routine';
  categories: CategoryId[];
  kind: SourceKind;
  reliability: Reliability;
  /** GitHub release feeds: drop pre-releases/nightlies unless notable. */
  releaseFilter?: 'stable-only' | 'all';
  tested?: { at: string; result: string };
}

const gh = (
  id: string, repo: string, name: string, categories: CategoryId[],
  releaseFilter: SourceDef['releaseFilter'] = 'stable-only',
): SourceDef => ({
  id, name, homepage: `https://github.com/${repo}`,
  feedUrl: `https://github.com/${repo}/releases.atom`, fetch: 'atom',
  categories, kind: 'github', reliability: 'primary', releaseFilter,
});

const web = (
  id: string, name: string, homepage: string, feedUrl: string | null,
  fetchKind: SourceDef['fetch'], categories: CategoryId[], kind: SourceKind, reliability: Reliability,
): SourceDef => ({ id, name, homepage, feedUrl, fetch: fetchKind, categories, kind, reliability });

export const SOURCES: SourceDef[] = [
  // 01 3D art and technology
  web('blender-dev', 'Blender Developers Blog', 'https://code.blender.org/', 'https://code.blender.org/feed/', 'rss', ['3d-art'], 'developer-blog', 'primary'),
  web('blender-news', 'Blender.org news', 'https://www.blender.org/news/', 'https://www.blender.org/feed/', 'rss', ['3d-art'], 'official', 'primary'),
  web('sidefx', 'SideFX Houdini news', 'https://www.sidefx.com/community/', null, 'routine', ['3d-art'], 'official', 'primary'),
  web('substance', 'Adobe Substance 3D', 'https://www.adobe.com/products/substance3d.html', null, 'routine', ['3d-art'], 'official', 'primary'),
  web('80lv', '80 Level', 'https://80.lv/articles', null, 'routine', ['3d-art', 'game-dev'], 'publication', 'established'),
  gh('gh-openusd', 'PixarAnimationStudios/OpenUSD', 'OpenUSD releases', ['3d-art']),
  gh('gh-materialx', 'AcademySoftwareFoundation/MaterialX', 'MaterialX releases', ['3d-art']),
  gh('gh-colmap', 'colmap/colmap', 'COLMAP releases', ['3d-art']),
  gh('gh-gsplat', 'nerfstudio-project/gsplat', 'gsplat releases', ['3d-art']),

  // 02 Game development
  gh('gh-godot', 'godotengine/godot', 'Godot releases', ['game-dev']),
  web('godot-blog', 'Godot Engine news', 'https://godotengine.org/blog/', 'https://godotengine.org/rss.xml', 'rss', ['game-dev'], 'official', 'primary'),
  web('unreal', 'Unreal Engine news', 'https://www.unrealengine.com/en-US/news', null, 'routine', ['game-dev'], 'official', 'primary'),
  web('unreal-dev', 'Epic Developer Community', 'https://dev.epicgames.com/community/', null, 'routine', ['game-dev'], 'docs', 'primary'),
  web('unity-blog', 'Unity blog', 'https://unity.com/blog', null, 'routine', ['game-dev'], 'official', 'primary'),
  gh('gh-bevy', 'bevyengine/bevy', 'Bevy releases', ['game-dev']),
  web('r-unreal', 'r/unrealengine', 'https://www.reddit.com/r/unrealengine/', 'https://www.reddit.com/r/unrealengine/top/.rss?t=day', 'atom', ['game-dev'], 'reddit', 'community'),

  // 03 Large language models
  web('anthropic-news', 'Anthropic news', 'https://www.anthropic.com/news', null, 'routine', ['llm', 'agents'], 'official', 'primary'),
  web('openai-news', 'OpenAI news', 'https://openai.com/news/', 'https://openai.com/news/rss.xml', 'rss', ['llm', 'agents'], 'official', 'primary'),
  web('deepmind-blog', 'Google DeepMind blog', 'https://deepmind.google/discover/blog/', 'https://deepmind.google/blog/rss.xml', 'rss', ['llm'], 'official', 'primary'),
  web('xai-news', 'xAI news', 'https://x.ai/news', null, 'routine', ['llm', 'agents'], 'official', 'primary'),
  web('arxiv-cl', 'arXiv cs.CL', 'https://arxiv.org/list/cs.CL/new', 'https://rss.arxiv.org/rss/cs.CL', 'rss', ['llm'], 'paper', 'primary'),
  web('simonw', 'Simon Willison', 'https://simonwillison.net/', 'https://simonwillison.net/atom/everything/', 'atom', ['llm', 'agents'], 'publication', 'established'),

  // 04 AI assistants and agents
  gh('gh-claude-code', 'anthropics/claude-code', 'Claude Code releases', ['agents']),
  gh('gh-codex', 'openai/codex', 'Codex CLI releases', ['agents']),
  gh('gh-gemini-cli', 'google-gemini/gemini-cli', 'Gemini CLI releases', ['agents']),
  gh('gh-mcp-spec', 'modelcontextprotocol/modelcontextprotocol', 'MCP specification releases', ['agents'], 'all'),
  web('anthropic-docs-rn', 'Claude platform release notes', 'https://platform.claude.com/docs/en/release-notes/overview', null, 'routine', ['llm', 'agents'], 'docs', 'primary'),

  // 05 Open-source and open-weight models
  web('hf-blog', 'Hugging Face blog', 'https://huggingface.co/blog', 'https://huggingface.co/blog/feed.xml', 'rss', ['open-models'], 'official', 'primary'),
  gh('gh-ollama', 'ollama/ollama', 'Ollama releases', ['open-models']),
  gh('gh-vllm', 'vllm-project/vllm', 'vLLM releases', ['open-models']),
  gh('gh-transformers', 'huggingface/transformers', 'Transformers releases', ['open-models']),
  gh('gh-llamacpp', 'ggml-org/llama.cpp', 'llama.cpp releases', ['open-models']),
  web('r-localllama', 'r/LocalLLaMA', 'https://www.reddit.com/r/LocalLLaMA/', 'https://www.reddit.com/r/LocalLLaMA/top/.rss?t=day', 'atom', ['open-models'], 'reddit', 'community'),

  // 06 AI video editing
  gh('gh-whisperx', 'm-bain/whisperX', 'WhisperX releases', ['ai-video-editing']),
  gh('gh-faster-whisper', 'SYSTRAN/faster-whisper', 'faster-whisper releases', ['ai-video-editing']),
  web('resolve', 'DaVinci Resolve news', 'https://www.blackmagicdesign.com/products/davinciresolve', null, 'routine', ['ai-video-editing'], 'official', 'primary'),
  web('premiere', 'Adobe Premiere news', 'https://blog.adobe.com/en/topics/premiere-pro', null, 'routine', ['ai-video-editing'], 'official', 'primary'),
  web('descript', 'Descript changelog', 'https://www.descript.com/changelog', null, 'routine', ['ai-video-editing'], 'official', 'primary'),

  // 07 Generative image AI
  gh('gh-diffusers', 'huggingface/diffusers', 'Diffusers releases', ['gen-image', 'gen-video']),
  web('bfl', 'Black Forest Labs', 'https://bfl.ai/blog', null, 'routine', ['gen-image'], 'official', 'primary'),
  web('r-sd', 'r/StableDiffusion', 'https://www.reddit.com/r/StableDiffusion/', 'https://www.reddit.com/r/StableDiffusion/top/.rss?t=day', 'atom', ['gen-image', 'gen-video'], 'reddit', 'community'),

  // 08 Generative video AI
  gh('gh-ltx', 'Lightricks/LTX-Video', 'LTX-Video releases', ['gen-video'], 'all'),
  web('runway', 'Runway changelog', 'https://runwayml.com/changelog', null, 'routine', ['gen-video'], 'official', 'primary'),
  web('veo', 'Google Veo', 'https://deepmind.google/models/veo/', null, 'routine', ['gen-video'], 'official', 'primary'),
  web('kling', 'Kling AI', 'https://klingai.com/', null, 'routine', ['gen-video'], 'official', 'primary'),

  // 09 ComfyUI
  gh('gh-comfyui', 'comfyanonymous/ComfyUI', 'ComfyUI releases', ['comfyui'], 'all'),
  gh('gh-comfyui-frontend', 'Comfy-Org/ComfyUI_frontend', 'ComfyUI frontend releases', ['comfyui']),
  web('comfy-blog', 'ComfyUI blog', 'https://blog.comfy.org/', null, 'routine', ['comfyui'], 'official', 'primary'),
  web('r-comfyui', 'r/comfyui', 'https://www.reddit.com/r/comfyui/', 'https://www.reddit.com/r/comfyui/top/.rss?t=day', 'atom', ['comfyui'], 'reddit', 'community'),

  // 10 Higgsfield
  web('higgsfield', 'Higgsfield', 'https://higgsfield.ai/', null, 'routine', ['higgsfield'], 'official', 'primary'),
  web('higgsfield-x', 'Higgsfield on X', 'https://x.com/higgsfield_ai', null, 'routine', ['higgsfield'], 'x', 'primary'),

  // 11 AI backend and data engineering
  gh('gh-duckdb', 'duckdb/duckdb', 'DuckDB releases', ['ai-backend']),
  gh('gh-langgraph', 'langchain-ai/langgraph', 'LangGraph releases', ['ai-backend', 'agents']),
  gh('gh-llamaindex', 'run-llama/llama_index', 'LlamaIndex releases', ['ai-backend']),
  web('cf-blog', 'Cloudflare blog', 'https://blog.cloudflare.com/', 'https://blog.cloudflare.com/rss/', 'rss', ['ai-backend'], 'developer-blog', 'primary'),

  // 12 AI motion design
  gh('gh-remotion', 'remotion-dev/remotion', 'Remotion releases', ['motion-design']),
  gh('gh-motion', 'motiondivision/motion', 'Motion releases', ['motion-design', 'frontend']),
  web('rive', 'Rive blog', 'https://rive.app/blog', null, 'routine', ['motion-design'], 'official', 'primary'),

  // 13 Interactive frontend development
  gh('gh-threejs', 'mrdoob/three.js', 'three.js releases', ['frontend']),
  gh('gh-gsap', 'greensock/GSAP', 'GSAP releases', ['frontend', 'motion-design']),
  gh('gh-r3f', 'pmndrs/react-three-fiber', 'react-three-fiber releases', ['frontend']),
  web('codrops', 'Codrops', 'https://tympanus.net/codrops/', 'https://tympanus.net/codrops/feed/', 'rss', ['frontend'], 'publication', 'established'),
  web('webkit', 'WebKit blog', 'https://webkit.org/blog/', 'https://webkit.org/feed/', 'rss', ['frontend'], 'official', 'primary'),

  // 14 Emerging technology radar
  web('arxiv-ai', 'arXiv cs.AI', 'https://arxiv.org/list/cs.AI/new', 'https://rss.arxiv.org/rss/cs.AI', 'rss', ['radar'], 'paper', 'primary'),
  web('hn', 'Hacker News front page', 'https://news.ycombinator.com/', 'https://news.ycombinator.com/rss', 'rss', ['radar'], 'community', 'community'),
  web('yt-search', 'YouTube technical demos', 'https://www.youtube.com/', null, 'routine', ['radar'], 'youtube', 'community'),
];

export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);
