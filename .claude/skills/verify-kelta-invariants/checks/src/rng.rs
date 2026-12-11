pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }

    pub fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        ((self.0.wrapping_mul(0x2545_F491_4F6C_DD1D) >> 33) as usize) % n
    }

    pub fn one_in(&mut self, n: usize) -> bool {
        self.below(n) == 0
    }

    pub fn pick<'a, T>(&mut self, v: &'a [T]) -> &'a T {
        &v[self.below(v.len())]
    }
}

pub fn seeds(default_cases: u64) -> std::ops::Range<u64> {
    let env = |k: &str| std::env::var(k).ok().and_then(|v| v.parse::<u64>().ok());
    match env("VERIFY_SEED") {
        Some(s) => s..s + 1,
        None => 1..1 + env("VERIFY_CASES").unwrap_or(default_cases),
    }
}

pub fn every_seed(name: &str, cases: u64, case: fn(u64) -> Result<(), String>) {
    let all = seeds(cases);
    println!("{name}: seeds {}..{}", all.start, all.end);
    let next = std::sync::atomic::AtomicU64::new(all.start);
    let broken = std::sync::Mutex::new(Vec::new());
    std::thread::scope(|s| {
        for _ in 0..8 {
            s.spawn(|| {
                loop {
                    let seed = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                    if !all.contains(&seed) {
                        return;
                    }
                    if let Err(why) = case(seed) {
                        broken.lock().unwrap().push((seed, why));
                    }
                }
            });
        }
    });
    let mut broken = broken.into_inner().unwrap();
    broken.sort();
    for (seed, why) in broken.iter().take(3) {
        println!("\nVERIFY_SEED={seed}\n{why}");
    }
    assert!(broken.is_empty(), "{name}: {} of {} seeds broke the promise", broken.len(), all.end - all.start);
}
