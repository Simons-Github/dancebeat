"""Trains the scoring model of Etappe 16b on the features of `bun run ml-export`.

Run isolated, with the venv of scripts/ml/requirements.txt (outside the repo):

    <venv>/bin/python -I scripts/ml/train.py train --name base [--runs 0-0,1-2] [--set lr=0.001]
    <venv>/bin/python -I scripts/ml/train.py score --name base --split val
    <venv>/bin/python -I scripts/ml/train.py score --name base --split test

Round 2 (`bun run ml-export-v2`) uses its own folder, `--base eval-results/ml/v2`, and scores
every model of a folder on its pairs:

    <venv>/bin/python -I scripts/ml/train.py score-all --base eval-results/ml/v2 --name final \
        --models eval-results/ml/model/final --split test

`train` only ever looks at the validation pairs. `score --split test` runs once per name, after
the configuration is frozen. Splits, windows and the reported metrics come from TypeScript
(`ml-export`, `ml-report`); this file computes no angles and derives no split. Everything runs on
the CPU with deterministic algorithms, so a run repeats bit for bit.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "eval-results" / "ml"
FEATURES = BASE / "features"

# Augmentation of the player side, per joint pair, from `bun run ml-noise` (two real MediaPipe
# tracks against AIST++): white angle noise in degrees and share of missing angles.
NOISE_DEG = {"Shoulder": 4.6, "Elbow": 7.5, "Hip": 3.8, "Knee": 6.2, "torsoLean": 1.1}
MISSING = {"Shoulder": 0.10, "Elbow": 0.16, "Hip": 0.16, "Knee": 0.23, "torsoLean": 0.0}
EMPTY_SAMPLE = 0.05

DEFAULTS = {
    # "siamese": one embedding per side, cosine. "diff": a CNN over the wrapped angle
    # differences of both sides at several time lags.
    "model": "siamese",
    "augment": True,
    # "window": all samples; "pose": only the sample next to the move time (ablation).
    "input": "window",
    "channels": 64,
    "embedding": 64,
    # diff only: player shifted by -lags..+lags samples, and in-batch negatives per row.
    "lags": 2,
    "negatives": 8,
    "lr": 1e-3,
    "weight_decay": 1e-2,
    "dropout": 0.0,
    "temperature": 0.1,
    "batch": 256,
    "epochs": 40,
    "patience": 8,
    "seed": 16,
    # "early": stop on the validation pairs of the run and keep the best epoch. "fixed": train
    # exactly `epochs` epochs, keep the last state, record the validation of every epoch.
    "stop": "early",
    # Use the mirrored negatives of the rows (exports with seven columns).
    "mirror": False,
}
# Window sample 7 lies 50 ms before the move time (samples run from t - 750 to t + 250 ms).
POSE_SAMPLE = 7


def per_angle(table: dict, angles: list) -> torch.Tensor:
    return torch.tensor([next(v for k, v in table.items() if a.endswith(k)) for a in angles])


def decode(raw: np.ndarray, meta: dict):
    """int16 windows [..., samples, angles] to degrees (0 where missing) and a presence mask."""
    t = torch.from_numpy(np.ascontiguousarray(raw))
    mask = t != meta["missing"]
    deg = torch.where(mask, t.float() / meta["angleScale"], torch.zeros(()))
    return deg, mask


def augment(deg: torch.Tensor, mask: torch.Tensor, angles: list, generator: torch.Generator):
    """Angle noise and dropouts: joints for a whole window or single samples, and empty samples."""
    noise = torch.randn(deg.shape, generator=generator) * per_angle(NOISE_DEG, angles)
    missing = per_angle(MISSING, angles) / 2
    n, samples, k = deg.shape
    gone_window = torch.rand((n, 1, k), generator=generator) < missing
    gone_sample = torch.rand((n, samples, k), generator=generator) < missing
    empty = torch.rand((n, samples, 1), generator=generator) < EMPTY_SAMPLE
    return deg + noise, mask & ~gone_window & ~gone_sample & ~empty


def crop(side: tuple, config: dict) -> tuple:
    """Pose ablation: only the sample next to the move time, on both sides."""
    if config["input"] != "pose":
        return side
    return tuple(t[:, POSE_SAMPLE : POSE_SAMPLE + 1] for t in side)


def features(deg: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    """[n, samples, angles] to [n, 3 * angles, samples]: sine, cosine (angles wrap) and mask."""
    rad = torch.deg2rad(deg)
    m = mask.float()
    return torch.cat([torch.sin(rad) * m, torch.cos(rad) * m, m], dim=-1).transpose(1, 2)


def lag_features(ref: tuple, player: tuple, lags: int) -> torch.Tensor:
    """For every lag, the features of the wrapped difference player(t + lag) - ref(t); missing
    where either side is missing or the lag leaves the window. [n, 3 * angles * lags, samples]."""
    deg, mask = player
    samples = deg.shape[1]
    out = []
    for lag in range(-lags, lags + 1):
        index = torch.arange(samples) + lag
        inside = (index >= 0) & (index < samples)
        index = index.clamp(0, samples - 1)
        both = ref[1] & mask[:, index] & inside[None, :, None]
        out.append(features(deg[:, index] - ref[0], both))
    return torch.cat(out, dim=1)


class Siamese(nn.Module):
    """Small 1D CNN over time on each side; the flattened output keeps where in the window a
    movement is. Score: cosine of the two embeddings."""

    def __init__(self, angles: int, samples: int, config: dict):
        super().__init__()
        c = config["channels"]
        self.temperature = config["temperature"]
        self.conv = nn.Sequential(
            nn.Conv1d(3 * angles, c, 3, padding=1),
            nn.GELU(),
            nn.Conv1d(c, c, 3, padding=2, dilation=2),
            nn.GELU(),
            nn.Conv1d(c, c // 2, 3, padding=1),
            nn.GELU(),
        )
        self.drop = nn.Dropout(config["dropout"])
        self.head = nn.Linear((c // 2) * samples, config["embedding"])

    def embed(self, side: tuple) -> torch.Tensor:
        h = self.drop(self.conv(features(*side)).flatten(1))
        return F.normalize(self.head(h), dim=1)

    def forward(self, ref: tuple, player: tuple) -> torch.Tensor:
        return (self.embed(ref) * self.embed(player)).sum(1)

    def loss(self, ref, pos, hard, present, cls, generator) -> torch.Tensor:
        negatives = torch.stack([self.embed(side) for side in hard], dim=1)
        return contrastive_loss(
            self.embed(ref), self.embed(pos), negatives, present, cls, self.temperature
        )


class Difference(nn.Module):
    """CNN over the lagged angle differences of a pair; the output is its score."""

    def __init__(self, angles: int, samples: int, config: dict):
        super().__init__()
        c = config["channels"]
        self.lags = config["lags"]
        self.negatives = config["negatives"]
        self.net = nn.Sequential(
            nn.Conv1d(3 * angles * (2 * self.lags + 1), c, 1),
            nn.GELU(),
            nn.Conv1d(c, c, 3, padding=1),
            nn.GELU(),
            nn.Flatten(),
            nn.Dropout(config["dropout"]),
            nn.Linear(c * samples, c),
            nn.GELU(),
            nn.Linear(c, 1),
        )

    def forward(self, ref: tuple, player: tuple) -> torch.Tensor:
        return self.net(lag_features(ref, player, self.lags)).squeeze(1)

    def loss(self, ref, pos, hard, present, cls, generator) -> torch.Tensor:
        """InfoNCE with the positive, the row's hard negatives and positives of other rows of
        another class."""
        n = len(cls)
        scores = [self(ref, pos)[:, None]]
        negatives = torch.stack([self(ref, side) for side in hard], dim=1)
        scores.append(negatives.masked_fill(~present, -torch.inf))
        pick = torch.randint(n, (n, self.negatives), generator=generator)
        others = self(
            tuple(t.repeat_interleave(self.negatives, 0) for t in ref),
            tuple(t[pick.flatten()] for t in pos),
        ).view(n, self.negatives)
        scores.append(others.masked_fill(cls[pick] == cls[:, None], -torch.inf))
        logits = torch.cat(scores, dim=1)
        return F.cross_entropy(logits, torch.zeros(n, dtype=torch.long))


MODELS = {"siamese": Siamese, "diff": Difference}


def build_model(meta: dict, config: dict) -> nn.Module:
    samples = 1 if config["input"] == "pose" else meta["samples"]
    return MODELS[config["model"]](len(meta["angles"]), samples, config)


def contrastive_loss(ref, pos, negatives, present, cls, temperature):
    """InfoNCE, reference against its positive. Negatives: the positives of other classes in the
    batch (same class excluded, moves repeat), plus the row's own hard negatives
    [n, kinds, embedding] where `present`."""
    batch = ref @ pos.T
    other_class = cls[:, None] != cls[None, :]
    keep = other_class | torch.eye(len(cls), dtype=torch.bool)
    hard = (ref[:, None, :] * negatives).sum(-1)
    logits = torch.cat(
        [batch.masked_fill(~keep, -torch.inf), hard.masked_fill(~present, -torch.inf)], dim=1
    )
    return F.cross_entropy(logits / temperature, torch.arange(len(cls)))


def auc(positives: np.ndarray, negatives: np.ndarray) -> float:
    """Chance that a positive scores above a negative, ties counting half."""
    neg = np.sort(negatives)
    below = np.searchsorted(neg, positives, side="left")
    not_above = np.searchsorted(neg, positives, side="right")
    return float((below + not_above).sum() / (2 * len(positives) * len(neg)))


class Data:
    def __init__(self, features_dir: Path = FEATURES):
        self.meta = json.loads((features_dir / "meta.json").read_text())
        m = self.meta
        shape = (m["windows"], m["variants"], m["samples"], len(m["angles"]))
        # Mapped, not loaded: several training processes share one table.
        self.windows = np.memmap(
            features_dir / "windows.i16", dtype="<i2", mode="r", shape=shape
        )
        self.dir = features_dir
        text = (features_dir.parent / "pairs.jsonl").read_bytes()
        if hashlib.sha256(text).hexdigest() != m["pairsSha256"]:
            raise SystemExit("pairs.jsonl passt nicht zum Export: `bun run ml-export` neu ausführen")
        self.pairs = [json.loads(line) for line in text.splitlines()]
        self.eval = np.memmap(features_dir / "eval.i16", dtype="<i2", mode="r").reshape(
            (m["pairs"], 2, m["samples"], len(m["angles"]))
        )

    def rows(self, run: str) -> torch.Tensor:
        file = self.run_info(run).get("file", f"run-{run}.i32")
        table = np.fromfile(self.dir / file, dtype="<i4")
        return torch.from_numpy(table.reshape(-1, self.meta.get("columns", 6)).copy()).long()

    def run_info(self, run: str) -> dict:
        return next(r for r in self.meta["runs"] if r["run"] == run)

    def pair_indices(self, split: str, run: str | None = None) -> list:
        return [
            i
            for i, p in enumerate(self.pairs)
            if p["split"] == split
            and (run is None or f"{p['dancerFold']}-{p['chFold']}" == run)
        ]


@torch.no_grad()
def similarities(model: nn.Module, data: Data, indices: list, config: dict) -> np.ndarray:
    model.eval()
    out = []
    for start in range(0, len(indices), 4096):
        raw = np.asarray(data.eval[indices[start : start + 4096]])
        ref, player = (crop(decode(raw[:, s], data.meta), config) for s in (0, 1))
        out.append(model(ref, player).numpy())
    return np.concatenate(out)


def validation(model, data: Data, indices: list, config: dict) -> dict:
    scores = similarities(model, data, indices, config)
    types = np.array([data.pairs[i]["type"] for i in indices])
    return {t: auc(scores[types == "pos"], scores[types == t]) for t in ("otherCh", "shift")}


def train_run(data: Data, run: str, config: dict, log=print) -> tuple[nn.Module, dict]:
    meta = data.meta
    # One seed per run, independent of which runs are trained before it. A run of the export may
    # fix its own seed (final models of round 2).
    info = data.run_info(run)
    seed = info["seed"] if "seed" in info else config["seed"] * 100 + int(run[0]) * 10 + int(run[2])
    torch.manual_seed(seed)
    generator = torch.Generator().manual_seed(seed)
    model = build_model(meta, config)
    optimiser = torch.optim.AdamW(
        model.parameters(), lr=config["lr"], weight_decay=config["weight_decay"]
    )
    rows = data.rows(run)
    if config["mirror"] and rows.shape[1] < 7:
        raise SystemExit("mirror=true braucht einen Export mit gespiegelten Negativen")
    if rows.shape[1] == 7 and not config["mirror"]:
        rows = rows[:, [0, 1, 2, 3, 4, 6]]
    # Columns: reference, positive, the negatives (-1 = none), class.
    negative_columns = range(2, rows.shape[1] - 1)
    val = data.pair_indices("val", run)
    fixed = config["stop"] == "fixed"
    if not val and not fixed:
        raise SystemExit(f"{run} hat keine Validierung: stop=fixed")
    windows = data.windows

    def side(ids: torch.Tensor, player: bool) -> tuple:
        n = len(ids)
        if player and config["augment"]:
            variant = torch.randint(meta["variants"], (n,), generator=generator)
        else:
            variant = torch.zeros(n, dtype=torch.long)
        deg, mask = decode(windows[ids.numpy(), variant.numpy()], meta)
        if player and config["augment"]:
            deg, mask = augment(deg, mask, meta["angles"], generator)
        return crop((deg, mask), config)

    best = {"otherCh": -1.0, "shift": 0.0, "epoch": 0}
    state = None
    history: list = []
    for epoch in range(1, config["epochs"] + 1):
        model.train()
        total = 0.0
        order = torch.randperm(len(rows), generator=generator)
        for start in range(0, len(rows), config["batch"]):
            b = rows[order[start : start + config["batch"]]]
            loss = model.loss(
                side(b[:, 0], player=False),
                side(b[:, 1], player=True),
                # Window id -1 (no freestyle clip) is masked by `present`.
                [side(b[:, c].clamp(min=0), player=True) for c in negative_columns],
                b[:, 2:-1] >= 0,
                b[:, -1],
                generator,
            )
            optimiser.zero_grad()
            loss.backward()
            optimiser.step()
            total += loss.item() * len(b)
        scores = validation(model, data, val, config) if val else {}
        log(
            f"  {run} Epoche {epoch:2d}  Loss {total / len(rows):.3f}  "
            + "  ".join(f"Val {k} {v:.4f}" for k, v in scores.items())
        )
        history.append({"epoch": epoch, "loss": total / len(rows), **scores})
        if fixed:
            best = {**scores, "epoch": epoch}
            state = {k: v.clone() for k, v in model.state_dict().items()}
        # Early stopping on the main metric of the validation pairs.
        elif scores["otherCh"] > best["otherCh"]:
            best = {**scores, "epoch": epoch}
            state = {k: v.clone() for k, v in model.state_dict().items()}
        elif epoch - best["epoch"] >= config["patience"]:
            break
    model.load_state_dict(state)
    return model, {**best, "history": history} if fixed else best


def git_state() -> dict:
    def git(*args):
        return subprocess.run(
            ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()

    return {
        "commit": git("rev-parse", "HEAD"),
        "dirty": bool(git("status", "--porcelain")),
        "trainSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
    }


def parse_config(pairs: list) -> dict:
    config = dict(DEFAULTS)
    for item in pairs:
        key, _, value = item.partition("=")
        if key not in config:
            raise SystemExit(f"Unbekannte Einstellung: {key}")
        kind = type(config[key])
        if kind is bool and value not in ("true", "false"):
            raise SystemExit(f"{key}: true oder false")
        config[key] = value == "true" if kind is bool else kind(value)
    if config["model"] not in MODELS or config["input"] not in ("window", "pose"):
        raise SystemExit("model: siamese oder diff; input: window oder pose")
    return config


def feature_hashes(data: Data) -> dict:
    """sha256 of every exported file the training read."""
    names = ["meta.json", "windows.i16", "eval.i16"]
    names += [data.run_info(r).get("file", f"run-{r}.i32") for r in all_runs(data)]
    return {n: hashlib.sha256((data.dir / n).read_bytes()).hexdigest() for n in sorted(set(names))}


def all_runs(data: Data) -> list:
    return [r["run"] for r in data.meta["runs"]]


def mean_validation(out: Path, runs: list) -> str:
    done = [json.loads((out / f"val-{r}.json").read_text()) for r in runs]
    return ", ".join(
        f"{key} {np.mean([d[key] for d in done]):.4f}"
        for key in ("otherCh", "shift")
        if all(key in d for d in done)
    )


def command_train(args, data: Data):
    config = parse_config(args.set)
    out = BASE / "model" / args.name
    if (out / "test-scores.jsonl").exists():
        raise SystemExit(f"{args.name} wurde schon auf dem Test bewertet: neuen Namen wählen")
    out.mkdir(parents=True, exist_ok=True)
    saved = out / "config.json"
    if saved.exists() and json.loads(saved.read_text())["config"] != config:
        raise SystemExit(f"{args.name} hat eine andere Konfiguration: neuen Namen wählen")
    # Replaced in one step: several processes may train runs of the same name at once.
    partial = out / f"config.json.{os.getpid()}"
    partial.write_text(json.dumps({"config": config, "git": git_state()}, indent=2) + "\n")
    partial.replace(saved)
    runs = args.runs.split(",") if args.runs else all_runs(data)
    for run in runs:
        started = time.time()
        model, best = train_run(data, run, config, log=print if args.verbose else lambda _: None)
        torch.save(model.state_dict(), out / f"run-{run}.pt")
        (out / f"val-{run}.json").write_text(json.dumps(best) + "\n")
        scores = "".join(f", Val {k} {best[k]:.4f}" for k in ("otherCh", "shift") if k in best)
        print(
            f"{run}: Epoche {best['epoch']}{scores}, {time.time() - started:.0f} s",
            flush=True,
        )
    print(f"{args.name} Mittel Val über {len(runs)} Läufe: {mean_validation(out, runs)}")


def command_score(args, data: Data):
    out = BASE / "model" / args.name
    saved = json.loads((out / "config.json").read_text())
    config = saved["config"]
    target = out / f"{args.split}-scores.jsonl"
    if args.split == "test" and target.exists():
        raise SystemExit(f"{target} gibt es schon: der Test läuft je Name nur einmal")
    runs = args.runs.split(",") if args.runs else all_runs(data)
    if args.split == "test" and runs != all_runs(data):
        raise SystemExit("Der Test braucht alle Läufe")
    scores = {}
    for run in runs:
        model = build_model(data.meta, config)
        model.load_state_dict(torch.load(out / f"run-{run}.pt", weights_only=True))
        indices = data.pair_indices(args.split, run)
        scores.update(zip(indices, similarities(model, data, indices, config).tolist()))
    # One line per pair of the split, in the order of pairs.jsonl; null for runs not scored.
    lines = [json.dumps({"score": scores.get(i)}) for i in data.pair_indices(args.split)]
    target.write_text("\n".join(lines) + "\n")
    if args.split == "test":
        info = {
            "config": config,
            "trained": saved["git"],
            "scored": git_state(),
            "features": feature_hashes(data),
            "weights": {
                r: hashlib.sha256((out / f"run-{r}.pt").read_bytes()).hexdigest() for r in runs
            },
        }
        (out / "test-info.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"{len(scores)} Paare → {target.relative_to(ROOT)}")


def command_score_all(args, data: Data):
    """Every model of a folder on every pair of a split: one score per model and pair. The test
    split once per name."""
    models = ROOT / args.models if args.models else BASE / "model" / args.name
    saved = json.loads((models / "config.json").read_text())
    config = {**DEFAULTS, **saved["config"]}
    out = BASE / "model" / args.name
    target = out / f"{args.split}-all-scores.jsonl"
    if args.split == "test" and target.exists():
        raise SystemExit(f"{target} gibt es schon: der Test läuft je Name nur einmal")
    weights = sorted(models.glob("run-*.pt"))
    if not weights:
        raise SystemExit(f"Keine Gewichte in {models}")
    indices = data.pair_indices(args.split)
    columns = {}
    for file in weights:
        model = build_model(data.meta, config)
        model.load_state_dict(torch.load(file, weights_only=True))
        columns[file.stem.removeprefix("run-")] = similarities(model, data, indices, config)
    out.mkdir(parents=True, exist_ok=True)
    lines = (
        json.dumps({"scores": {name: float(c[k]) for name, c in columns.items()}})
        for k in range(len(indices))
    )
    target.write_text("\n".join(lines) + "\n")
    if args.split == "test":
        info = {
            "config": config,
            "trained": saved["git"],
            "scored": git_state(),
            "features": feature_hashes(data),
            "weights": {w.name: hashlib.sha256(w.read_bytes()).hexdigest() for w in weights},
        }
        (out / "test-all-info.json").write_text(json.dumps(info, indent=2) + "\n")
    print(f"{len(indices)} Paare × {len(columns)} Modelle → {target.relative_to(ROOT)}")


def main(argv: list) -> None:
    global BASE
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["train", "score", "score-all"])
    parser.add_argument("--base", default="eval-results/ml", help="Ordner des Exports")
    parser.add_argument("--models", help="score-all: Ordner mit den Gewichten")
    parser.add_argument("--name", required=True)
    parser.add_argument("--runs", help="z. B. 0-0,1-2 (Standard: alle 15)")
    parser.add_argument("--set", action="append", default=[], metavar="KEY=VALUE")
    parser.add_argument("--split", choices=["val", "test"], default="val")
    # One thread by default: the thread count may change the order of reductions.
    parser.add_argument("--threads", type=int, default=1)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args(argv)
    if not args.name.replace("-", "").replace("_", "").isalnum():
        raise SystemExit("--name: nur Buchstaben, Ziffern, - und _")
    torch.use_deterministic_algorithms(True)
    torch.set_num_threads(args.threads)
    BASE = ROOT / args.base
    data = Data(BASE / "features")
    commands = {"train": command_train, "score": command_score, "score-all": command_score_all}
    commands[args.command](args, data)


if __name__ == "__main__":
    main(sys.argv[1:])
