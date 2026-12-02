use super::image::*;
use super::catalog::Fit;
use serde_json::json;

fn cfg(v: serde_json::Value) -> ImageCfgIn {
    serde_json::from_value(v).unwrap()
}

#[test]
fn sizes_keep_ratio_and_area() {
    let areas = [("720p", 921_600.0), ("1080p", 2_073_600.0), ("4k", 518_400.0)];
    for r in ["1:1", "4:3", "3:4", "3:2", "2:3", "16:9", "9:16", "21:9"] {
        let (a, b): (f64, f64) = {
            let mut it = r.split(':').map(|x| x.parse::<f64>().unwrap());
            (it.next().unwrap(), it.next().unwrap())
        };
        for (q, area) in areas {
            let s = size(r, q, 2_100_000).unwrap();
            assert_eq!((s.width % 16, s.height % 16), (0, 0), "{r} {q}");
            let got = (s.width * s.height) as f64;
            assert!((got - area).abs() / area < 0.04, "{r} {q} area {got}");
            let ratio = s.width as f64 / s.height as f64;
            assert!((ratio - a / b).abs() / (a / b) < 0.03, "{r} {q} ratio {ratio}");
            assert_eq!(s.upscale, q == "4k");
        }
    }
    let k = size("16:9", "4k", 2_100_000).unwrap();
    assert_eq!((k.width * 4, k.height * 4), (3840, 2176));
}

#[test]
fn size_2k_only_for_big_models_and_bad_input() {
    assert!(size("16:9", "2k", 2_100_000).is_err());
    let s = size("16:9", "2k", 4_200_000).unwrap();
    assert!(s.width >= 2544 && s.width <= 2576, "{}", s.width);
    assert!(size("2:1", "1080p", 4_200_000).is_err());
    assert!(size("16:9", "8k", 4_200_000).is_err());
}

#[test]
fn request_maps_fields() {
    let qwen = image_entry("qwen-image-2.1").unwrap();
    let klein = image_entry("flux2-klein-4b").unwrap();
    let c = cfg(json!({"model":"qwen-image-2.1","ratio":"16:9","quality":"1080p","count":3,"format":"jpg","jpeg_quality":80,"negative":"blurry","use_ref":true,"strength":0.4}));
    let s = size(&c.ratio, &c.quality, qwen.max_px).unwrap();
    let v = request(&c, qwen, &s, "a cat", Some("data:image/png;base64,AA"));
    assert_eq!(v["prompt"], json!("a cat"));
    assert_eq!(v["negative_prompt"], json!("blurry"));
    assert_eq!((v["width"].as_u64(), v["height"].as_u64()), (Some(s.width as u64), Some(s.height as u64)));
    assert_eq!(v["batch_count"], json!(3));
    assert_eq!(v["seed"], json!(-1));
    assert_eq!(v["output_format"], json!("jpeg"));
    assert_eq!(v["output_compression"], json!(80));
    assert_eq!(v["sample_params"]["sample_steps"], json!(qwen.steps));
    assert_eq!(v["sample_params"]["guidance"]["txt_cfg"], json!(qwen.guidance));
    assert_eq!(v["init_image"], json!("data:image/png;base64,AA"));
    assert_eq!(v["strength"], json!(0.4));
    // klein: no negative prompt; fixed seed and own steps; no image unless asked
    let c2 = cfg(json!({"model":"flux2-klein-4b","negative":"blurry","seed":7,"steps":6,"format":"webp"}));
    let s2 = size("1:1", "1080p", klein.max_px).unwrap();
    let v2 = request(&c2, klein, &s2, "a dog", Some("data:x"));
    assert!(v2.get("negative_prompt").is_none());
    assert!(v2.get("init_image").is_none());
    assert_eq!(v2["seed"], json!(7));
    assert_eq!(v2["sample_params"]["sample_steps"], json!(6));
    assert_eq!(v2["output_format"], json!("webp"));
    assert_eq!(v2["output_compression"], json!(90));
    // 4K: drawn as lossless PNG, upscaled afterwards; big images decode in tiles
    let c3 = cfg(json!({"model":"flux2-klein-4b","quality":"4k","format":"jpg"}));
    let s3 = size("16:9", "4k", klein.max_px).unwrap();
    assert_eq!(request(&c3, klein, &s3, "x", None)["output_format"], json!("png"));
    let big = size("1:1", "1080p", klein.max_px).unwrap();
    assert_eq!(request(&c2, klein, &big, "x", None)["vae_tiling_params"]["enabled"], json!(false));
    let qbig = size("1:1", "2k", qwen.max_px).unwrap();
    assert_eq!(request(&c, qwen, &qbig, "x", None)["vae_tiling_params"]["enabled"], json!(true));
}

#[test]
fn parse_job_states() {
    let q = json!({"status":"queued","progress":null});
    assert_eq!(parse_job(&q), JobState::Running { image: 1, step: 0, steps: 0 });
    let r = json!({"status":"generating","progress":{"completed":3,"pass":2,"stage":"sampling","total":4,"unit":"steps"}});
    assert_eq!(parse_job(&r), JobState::Running { image: 2, step: 3, steps: 4 });
    let d = json!({"status":"completed","result":{"images":[{"index":0,"b64_json":"aGk="},{"index":1,"b64_json":"eW8="}],"output_format":"jpeg"}});
    assert_eq!(parse_job(&d), JobState::Done(vec![b"hi".to_vec(), b"yo".to_vec()]));
    let f = json!({"status":"failed","error":{"code":"generation_failed","message":"out of memory"}});
    assert_eq!(parse_job(&f), JobState::Failed("out of memory".into()));
    assert_eq!(parse_job(&json!({"status":"cancelled"})), JobState::Cancelled);
}

#[test]
fn catalog_picks_one_by_memory() {
    let best = |ram: f64, vram: Option<f64>| image_recommend(ram, vram).into_iter().filter(|x| x.2).map(|x| x.0).collect::<Vec<_>>();
    assert_eq!(best(8.0, Some(8.0)), vec!["flux2-klein-4b"]);
    assert_eq!(best(16.0, Some(12.0)), vec!["z-image-turbo"]);
    assert_eq!(best(32.0, Some(16.0)), vec!["qwen-image-2.1"]);
    assert_eq!(best(32.0, None), vec!["qwen-image-2.1"]);
    assert!(best(4.0, None).is_empty());
    let r = image_recommend(16.0, Some(12.0));
    assert_eq!(r.iter().find(|x| x.0 == "qwen-image-2.1").unwrap().1, Fit::Fits);
}

#[test]
fn entries_are_pinned() {
    for e in IMAGE_ENTRIES {
        assert!(e.files.iter().any(|f| f.0 == "diffusion") && e.files.iter().any(|f| f.0 == "llm") && e.files.iter().any(|f| f.0 == "vae"), "{}", e.id);
        assert!(e.files.iter().all(|f| f.1.sha256.len() == 64 && f.1.size > 1_000_000), "{}", e.id);
        assert!(e.download_bytes() > 4_000_000_000);
    }
}

#[test]
fn llm_downloads_exclude_decisions_and_images() {
    assert!(super::is_llm_job("qwen3-8b"));
    assert!(!super::is_llm_job("decisions"));
    assert!(!super::is_llm_job("image:flux2-klein-4b"));
    assert!(!super::is_llm_job("image:upscaler"));
}
