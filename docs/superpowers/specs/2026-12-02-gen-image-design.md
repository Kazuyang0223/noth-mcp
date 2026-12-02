# NOTH 1.1 — Gen Image node (local image generation)

## Intent

The user wants NOTH to make images on the PC, inside a flow. A **Gen Image** node (Japanese: 画像生成) sits in the **Local AI** palette group next to Decisions AI and LLM. During ▶ Run it turns its instructions plus the value it receives into one or more images. The images show in the **run chat**, where the user can open them large and download them. The user wants it to "really work inside NOTH" on PCs with 8, 16 or 32 GB of RAM+VRAM, with no setup outside NOTH.

## Goals

- **Install like LLMs.** The Add model screen gets an **Image models** section using the same RAM/VRAM fit rule. It shows size, memory use and a recommendation, and asks for confirmation before downloading. Several image models can be installed. Removal is in Settings. Catalog:
  - **FLUX.2 klein 4B** (Apache 2.0, 4 steps). This is the 8 GB pick.
  - **Z-Image Turbo** (Apache 2.0, about 8 steps). This is the 16 GB pick.
  - **Qwen-Image 2.1** (7B, about 40 steps, best at text in images, takes negative prompts). This is the 32 GB pick.
  - Each catalog entry bundles everything the model needs: the diffusion model, the text encoder and the VAE. All files are pinned by SHA-256.
- **Runtime.** stable-diffusion.cpp **`sd-server`**, from the same pinned release family for CPU, Vulkan and CUDA. It follows the backend already chosen for LLMs.
  - It is started only when needed, with `--offload-to-cpu` when VRAM is below the model's need.
  - It goes through the **same single queue** as llama-server: one model loaded at a time. Loading an image model stops a loaded LLM, and the other way round.
  - It stops when the queue is empty.
- **Node settings** (details panel):
  1. **Instructions**, using the node's `do` text. The prompt sent is the instructions plus the received value.
  2. **Model**: one of the installed image models.
  3. **Aspect ratio**: 1:1, 4:3, 3:4, 3:2, 2:3, 16:9, 9:16 or 21:9.
  4. **Quality**:
     - **720p**: about 0.9 MP, for example 1280×720 at 16:9.
     - **1080p**: about 2 MP, for example 1920×1080.
     - **2K**: about 3.7 MP, for example 2560×1440. Offered only for models that can draw that size natively (Qwen-Image 2.1). Otherwise it is shown as unavailable.
     - **4K**: drawn at 1080p, then upscaled ×2 with an ESRGAN ×4 upscaler, for example to 3840×2160.
     - Width and height are computed from ratio and quality and rounded to a multiple of 16.
  5. **Count**: 1–4.
  6. **Format**: PNG, JPG or WebP. JPG and WebP have a quality slider (default 90).
  7. **Seed**: random (default) or a fixed number. Images from one run with a fixed seed use seed, seed+1, and so on.
  8. **Avoid** (negative prompt). Shown only for models that use it (Qwen-Image 2.1). For the others it is hidden.
  9. **Use attached image**: OFF/ON plus a strength value. When ON, the first image attachment travelling with the value is sent as a reference or init image, so the model redraws from it.
  10. **Advanced** (collapsed): steps and guidance. Both default to "Auto", which means the model's recommended values from the catalog.
- **Run chat.**
  - While an image node works, the chat shows a bubble with the node title and live progress (for example "Generating 12/20"). The bubble is replaced by the images when they are done.
  - Images sit in a grid. Clicking one opens it large in a lightbox. Each image has **Download**, which opens a save dialog with the file name and format pre-filled. When there are several images there is also **Save all**, which asks for a folder.
- **Flow value.** The node sends the images on `o1` as image attachments (the same carry the run node uses for files). The value text is the prompt that was used.
  - An **Output** node that receives images shows them in the run chat (as above).
  - On the node card it shows a small thumbnail.
  - An LLM node with a vision model downstream can see them.
  - `done` sends ON after.
- **Stop.** ■ Stop and a canvas reset cancel the running job through `POST /sdcpp/v1/jobs/{id}/cancel`.
- **Files.** Generated images are written to a temporary folder under NOTH_HOME, which is cleared when the app starts and when it exits. Nothing is kept unless the user downloads it.
- **File format and MCP.**
  - There is a new kind `image` with `image: {model, ratio, quality, count, format, jpeg_quality?, seed?, negative?, use_ref?, strength?, steps?, guidance?}`.
  - `validate`, `put`, `how`, `steps`, `check`, `kinds.json` and the MCP `put` description learn it.
  - For an AI that follows the saved file, `how` says: "image: produce an image from `do` + the received value if you can; otherwise describe the image you would make. `image.*` are NOTH's local settings; ignore them."
  - `check` warns when the instructions are empty or no model is set.
- **UI language.** The English label is "Gen Image" and the Japanese label is "画像生成". Chinese is "生成图像".

## Non-goals and anti-goals

- No LoRA, ControlNet, inpainting masks or video, even though sd-server has them.
- No image generation in NOTH Chat, and no NOTH Chat tool for it.
- No automatic saving to a user folder. Download is always explicit.
- The installer does not grow. The runtime and models download only on request.
- It must never break opening a file. If no image model is installed, the node shows a "model not installed" badge, and during ▶ Run it passes a text placeholder ("(image not generated: no model)") instead of failing the run.
- It must not run two models at once and run out of memory. The single queue is the guard.

## Approaches

| Option | Trade-off |
|---|---|
| **A. Resident `sd-server` (chosen by the user).** It is started per queue turn like llama-server and stopped when the queue is empty. It uses the native async API: `POST /sdcpp/v1/img_gen` → poll `GET /sdcpp/v1/jobs/{id}` for progress and result → `.../cancel`. | It reuses the existing `Model::run` lifecycle and queue. Progress and cancel come for free, and repeated images skip reloading. It needs a readiness check, since no health endpoint is documented: poll `GET /sdcpp/v1/capabilities` until it answers 200. |
| B. Run `sd-cli` once per job. | It is simpler, but adds 10–30 s of reload per job and gives no clean progress. Not chosen. |
| C. Python or ComfyUI. | It is a heavy install outside NOTH. Rejected. |

## Decided how

- **Server request mapping.**
  - The native `img_gen` request carries:
    - `prompt` and `negative_prompt`
    - `width` and `height`
    - `batch_count` and `seed`
    - `sample_params.sample_steps` and `sample_params.guidance.txt_cfg` (or `distilled_guidance` for distilled models, per the catalog)
    - `ref_images[]` or `init_image` plus `strength` as data URLs
    - `output_format` (`png`/`jpeg`/`webp`) and `output_compression`
  - 4K uses the `hires` object: `enabled`, `upscaler`, `scale:2`. The ESRGAN file sits in `--hires-upscalers-dir`.
  - The result is `result.images[].b64_json`.
- **Progress** is read from the job's `progress` and sent to the UI as an `image-progress` event `{node, step, steps}`, polled about every 500 ms.
- **The upscaler** (Real-ESRGAN ×4, about 64 MB, pinned) downloads the first time 4K is used, with a confirm. It also appears in the Image models list.
- **CUDA runtime size.** The sd.cpp CUDA build is about 430 MB plus a 560 MB cudart zip. If the cudart DLLs llama.cpp already installed match what sd.cpp needs, reuse them. Otherwise download them, and the Add model screen shows the real total.
- **Fit rule** is the same as LLMs: fast when `mem ≤ VRAM`, fits when `mem ≤ RAM − 3`. Each catalog entry's `mem_gb` includes the text encoder and VAE at the chosen quantization.

## Calls made for the builder (reviewer questions; Claude's calls, not the user's)

- **How images travel.** The simulation already carries attachments with a value (`Ask.att`, carried through signal flights in `engine.ts`).
  - Generated images join that carry as `Att {kind:"image", name, path}`, holding the temp-file **path**, not base64.
  - The run chat, Output thumbnails and a vision LLM load pixels only when they need them, through `read_attachment`. The limit for files in NOTH's own temp folder is raised so 4K PNGs load.
- **Verify sd-server before building on it.**
  - Task 1 pins the latest release (`master-1171-f93d45b` or newer).
  - It checks that `sd-server` exists in the Windows cpu, vulkan and cuda12 zips, and that `/sdcpp/v1/img_gen`, `/jobs/{id}`, `/cancel` and `hires` with `--hires-upscalers-dir` work, using a tiny model.
  - If the async API is missing, the builder falls back to approach B (`sd-cli` per job). The node settings stay the same and progress becomes "working…".
- **Low memory and 4K.**
  - 4K is allowed on every tier, with `--offload-to-cpu` when VRAM is short.
  - If generation fails (out of memory or anything else), the run chat shows the error in plain words, with a hint such as "try 1080p", and the node sends its placeholder text on.
  - There is no automatic retry.
- **Install.**
  - One confirm lists the runtime (with the real CUDA total if cudart cannot be reused) plus the model, with one total in GB.
  - The upscaler gets its own small confirm the first time 4K is used.
  - Failures use the same toast and retry path as LLM installs.
- **Temp folder.** It is cleared at app start and exit. During a session, when it passes 1 GB, the oldest images are deleted first.
- **Count.** It maps to `batch_count`, so images are made one after another by the server. Progress reads "image 2/4 · 12/20".
- **The attached-image switch.**
  - It is shown only for models whose catalog entry supports a reference or init image.
  - When it is ON but no image arrives, the node runs text-only and the chat notes "no image to use".
- **Stop.** It cancels the running job and drops queued work, which is the existing reset behavior. The server stops when the queue is empty, which is the existing rule.

## Left to the builder

- The exact GGUF quantizations and files for each model: the diffusion model, the text encoder (for example the Qwen3-4B or Qwen3-VL encoder each model needs) and the VAE. Pick them from stable-diffusion.cpp's own model docs, then pin SHA-256 and measure `mem_gb`. Size targets are about 6 GB total for klein 4B, about 10 GB for Z-Image Turbo and about 15 GB for Qwen-Image 2.1.
- The startup flags for each model's components. Check them with `sd-server -h` from the pinned release.
- How the job is driven in Rust. A blocking ureq poll inside `Model::run` is fine.
- The thumbnail size on the Output node card.

## Verification

- Rust unit tests cover:
  - size math for every ratio and quality
  - building the request JSON
  - parsing the job and progress responses
  - catalog fit and recommendations
  - validate/put/how for `image` nodes
- UI tests cover:
  - image attachments carried to the Output node and the run chat
  - progress bubble then images
  - cancel on Stop
  - the settings panel hiding Avoid and 2K by model
- Live check in the dev app, with NOTH_HOME set to a scratch folder and never the user's real data: install FLUX.2 klein 4B on CUDA, then make a 16:9 1080p PNG and one 4K image, then download one.
