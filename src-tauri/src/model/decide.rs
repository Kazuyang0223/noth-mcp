//! Prompt for a Decisions question and turning the model's first-token logprobs into option probabilities.
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Opt {
    pub name: String,
    #[serde(default)]
    pub means: String,
}

fn letter(i: usize) -> char {
    (b'A' + i as u8) as char
}

/// Qwen chat prompt: the options are lettered, and the model answers with one letter.
pub fn prompt(state: &str, question: &str, opts: &[Opt]) -> String {
    let mut list = String::new();
    for (i, o) in opts.iter().enumerate() {
        let means = o.means.trim();
        if means.is_empty() {
            list += &format!("{}) {}\n", letter(i), o.name.trim());
        } else {
            list += &format!("{}) {} (choose when: {})\n", letter(i), o.name.trim(), means);
        }
    }
    format!(
        "<|im_start|>system\nYou are a careful classifier. Read the state, then answer the question by picking the \
single option whose \"choose when\" description fits the state best. Reply with the option letter only.<|im_end|>\n<|im_start|>user\nState:\n{}\n\nQuestion: {}\n\nOptions:\n{list}\
Answer with the letter only.<|im_end|>\n<|im_start|>assistant\n",
        state.trim(),
        question.trim()
    )
}

/// Probability of each of `n` options from the first token's (token, logprob) list.
/// Letters missing from the list get 0; if none is present it is an error.
pub fn probs(top: &[(String, f64)], n: usize) -> Result<Vec<f64>, String> {
    let mut best: Vec<Option<f64>> = vec![None; n];
    for (tok, lp) in top {
        let t = tok.trim();
        let mut cs = t.chars();
        if let (Some(c), None) = (cs.next(), cs.next()) {
            let i = (c as u32).wrapping_sub('A' as u32) as usize;
            if i < n {
                best[i] = Some(best[i].map_or(*lp, |b: f64| b.max(*lp)));
            }
        }
    }
    let max = best.iter().flatten().cloned().fold(f64::NEG_INFINITY, f64::max);
    if max == f64::NEG_INFINITY {
        return Err("the model gave no usable answer".into());
    }
    let e: Vec<f64> = best.iter().map(|b| b.map_or(0.0, |lp| (lp - max).exp())).collect();
    let sum: f64 = e.iter().sum();
    Ok(e.into_iter().map(|x| x / sum).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn o(n: &str, m: &str) -> Opt {
        Opt { name: n.into(), means: m.into() }
    }
    fn t(v: &[(&str, f64)]) -> Vec<(String, f64)> {
        v.iter().map(|(a, b)| (a.to_string(), *b)).collect()
    }

    #[test]
    fn prompt_lists_letters() {
        let p = prompt("My payout failed", "Which team?", &[o("billing", "Payments"), o("sales", "")]);
        assert!(p.contains("A) billing (choose when: Payments)"), "{p}");
        assert!(p.contains("B) sales"), "{p}");
        assert!(p.contains("My payout failed") && p.contains("Which team?"), "{p}");
        assert!(p.ends_with("<|im_start|>assistant\n"), "{p}");
    }

    #[test]
    fn probs_normalises() {
        let p = probs(&t(&[("A", -0.1), ("B", -2.4), ("x", -0.5)]), 2).unwrap();
        assert!((p.iter().sum::<f64>() - 1.0).abs() < 1e-9);
        assert!(p[0] > 0.9, "{p:?}");
    }

    #[test]
    fn probs_missing_letter_zero() {
        assert_eq!(probs(&t(&[("A", -0.1)]), 3).unwrap(), vec![1.0, 0.0, 0.0]);
    }

    #[test]
    fn probs_none_err() {
        assert!(probs(&t(&[("x", -0.1)]), 2).is_err());
    }

    #[test]
    fn probs_space_token() {
        let p = probs(&t(&[(" B", -0.2), ("A", -3.0)]), 2).unwrap();
        assert!(p[1] > p[0]);
    }
}
