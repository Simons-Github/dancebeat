"""Tests for train.py: <venv>/bin/python -I scripts/ml/test_train.py"""

import hashlib
import importlib.util
import json
import sys
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path

import numpy as np
import torch

# -I leaves the script directory off sys.path, so load the module by file path.
_spec = importlib.util.spec_from_file_location("train", Path(__file__).with_name("train.py"))
assert _spec and _spec.loader
train = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(train)

ANGLES = [
    "leftShoulder", "rightShoulder", "leftElbow", "rightElbow", "leftHip", "rightHip",
    "leftKnee", "rightKnee", "torsoLean",
]
torch.use_deterministic_algorithms(True)
torch.set_num_threads(1)


def side(n: int, seed: int, samples: int = 11) -> tuple:
    g = torch.Generator().manual_seed(seed)
    return torch.rand((n, samples, 9), generator=g) * 360 - 180, torch.ones(
        (n, samples, 9), dtype=torch.bool
    )


def tiny_export(root: Path) -> "train.Data":
    """A synthetic export: 12 windows, one run, 8 training rows, 8 validation pairs."""
    features = root / "features"
    features.mkdir()
    rng = np.random.default_rng(1)
    rng.integers(-9000, 9000, (12, 2, 11, 9), dtype=np.int16).tofile(features / "windows.i16")
    rows = np.array([[i, i + 1, i + 2, i + 3, -1 if i % 2 else i + 4, i % 3] for i in range(8)])
    rows.astype("<i4").tofile(features / "run-0-0.i32")
    pairs = [
        {"split": split, "dancerFold": 0, "chFold": 0, "type": kind}
        for split in ("val", "test")
        for kind in ("pos", "otherCh", "shift", "pos")
    ]
    text = "".join(json.dumps(p) + "\n" for p in pairs).encode()
    (root / "pairs.jsonl").write_bytes(text)
    rng.integers(-9000, 9000, (8, 2, 11, 9), dtype=np.int16).tofile(features / "eval.i16")
    meta = {
        "angles": ANGLES, "angleScale": 100, "missing": -32768, "samples": 11, "variants": 2,
        "windows": 12, "pairs": 8, "runs": [{"run": "0-0", "rows": 8}],
        "pairsSha256": hashlib.sha256(text).hexdigest(),
    }
    (features / "meta.json").write_text(json.dumps(meta))
    return train.Data(features)


class Metric(unittest.TestCase):
    def test_auc_counts_ties_half(self):
        self.assertEqual(train.auc(np.array([2.0]), np.array([1.0])), 1)
        self.assertEqual(train.auc(np.array([1.0]), np.array([2.0])), 0)
        self.assertEqual(train.auc(np.array([1.0]), np.array([1.0])), 0.5)
        self.assertEqual(train.auc(np.array([3.0, 1.0]), np.array([2.0, 0.0])), 0.75)


class Input(unittest.TestCase):
    def test_decode_marks_missing(self):
        raw = np.array([[[-32768, 4500]]], dtype=np.int16)
        deg, mask = train.decode(raw, {"missing": -32768, "angleScale": 100})
        self.assertEqual(deg.tolist(), [[[0.0, 45.0]]])
        self.assertEqual(mask.tolist(), [[[False, True]]])

    def test_augment_only_removes_and_is_seeded(self):
        deg, mask = side(64, 2)
        mask[:, 3, 4] = False
        run = lambda: train.augment(deg, mask, ANGLES, torch.Generator().manual_seed(5))
        out, present = run()
        self.assertFalse((present & ~mask).any())
        self.assertTrue((mask & ~present).any())
        self.assertTrue(torch.equal(out, run()[0]))
        self.assertTrue(torch.equal(present, run()[1]))
        # The torso is never dropped on its own, only with an empty sample.
        torso = present[..., 8]
        self.assertGreater(torso.float().mean().item(), 0.85)

    def test_features_ignore_whole_turns_and_missing_values(self):
        deg, mask = side(2, 3)
        mask[0, 0, 0] = False
        a = train.features(deg, mask)
        other = deg.clone()
        other[0, 0, 0] += 90
        self.assertTrue(torch.allclose(a, train.features(other, mask)))
        self.assertTrue(torch.allclose(a, train.features(deg + 360, mask), atol=1e-5))

    def test_lag_features(self):
        deg, mask = side(1, 4)
        out = train.lag_features((deg, mask), (deg, mask), 1)
        self.assertEqual(tuple(out.shape), (1, 3 * 9 * 3, 11))
        zero_lag = out[0, 27:54]
        self.assertTrue(torch.allclose(zero_lag[9:18], torch.ones(9, 11)))  # cos 0
        self.assertTrue(torch.allclose(zero_lag[:9], torch.zeros(9, 11), atol=1e-6))
        # Lag -1 has no sample before the window.
        self.assertEqual(out[0, 18:27, 0].sum().item(), 0)

    def test_pose_input_is_one_sample(self):
        config = train.parse_config(["input=pose"])
        deg, mask = side(3, 1)
        cropped = train.crop((deg, mask), config)
        self.assertTrue(torch.equal(cropped[0], deg[:, 7:8]))
        for model in train.MODELS:
            c = {**config, "model": model}
            net = train.build_model({"angles": ANGLES, "samples": 11}, c)
            self.assertEqual(tuple(net(cropped, cropped).shape), (3,))


class Models(unittest.TestCase):
    def test_small_and_scored_per_pair(self):
        for model in train.MODELS:
            net = train.build_model(
                {"angles": ANGLES, "samples": 11}, train.parse_config([f"model={model}"])
            )
            self.assertLess(sum(p.numel() for p in net.parameters()), 100_000)
            self.assertEqual(tuple(net(side(5, 1), side(5, 2)).shape), (5,))

    def test_loss_ignores_rows_of_the_same_class(self):
        n = 4
        ref = torch.eye(n)
        pos = torch.eye(n)
        pos[1] = ref[0]  # a perfect "negative" for row 0 ...
        negatives = torch.zeros(n, 1, n)
        present = torch.zeros(n, 1, dtype=torch.bool)
        loss = lambda cls: train.contrastive_loss(
            ref, pos, negatives, present, torch.tensor(cls), 0.1
        ).item()
        # ... costs nothing when row 1 has row 0's class.
        self.assertLess(loss([0, 0, 1, 2]), loss([0, 1, 2, 3]))

    def test_missing_freestyle_has_no_effect(self):
        for model in train.MODELS:
            torch.manual_seed(1)
            net = train.build_model(
                {"angles": ANGLES, "samples": 11}, train.parse_config([f"model={model}"])
            ).eval()
            ref, pos, a, b = (side(4, s) for s in range(4))
            cls = torch.tensor([0, 1, 2, 3])
            present = torch.tensor([[True, True, False]] * 4)
            run = lambda free: net.loss(
                ref, pos, [a, b, free], present, cls, torch.Generator().manual_seed(1)
            ).item()
            self.assertEqual(run(side(4, 7)), run(side(4, 8)))

    def test_config_rejects_unknown_values(self):
        for bad in ("nope=1", "model=gru", "augment=yes", "input=video"):
            with self.assertRaises(SystemExit):
                train.parse_config([bad])


class Runs(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.data = tiny_export(self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def test_training_repeats_bit_for_bit(self):
        for model in train.MODELS:
            config = train.parse_config([f"model={model}", "epochs=2", "batch=4"])
            a, best_a = train.train_run(self.data, "0-0", config, log=lambda _: None)
            b, best_b = train.train_run(self.data, "0-0", config, log=lambda _: None)
            self.assertEqual(best_a, best_b)
            for key, value in a.state_dict().items():
                self.assertTrue(torch.equal(value, b.state_dict()[key]), key)

    def test_the_test_split_is_scored_once(self):
        base, root = train.BASE, train.ROOT
        train.BASE = train.ROOT = self.root
        try:
            git = train.git_state
            train.git_state = lambda: {"commit": "x", "dirty": False}
            args = Namespace(name="m", set=["epochs=1", "batch=4"], runs=None, verbose=False)
            train.command_train(args, self.data)
            score = Namespace(name="m", split="test", runs=None)
            train.command_score(score, self.data)
            with self.assertRaises(SystemExit):
                train.command_score(score, self.data)
            # Retraining under a scored name is refused too.
            with self.assertRaises(SystemExit):
                train.command_train(args, self.data)
        finally:
            train.BASE, train.ROOT = base, root
            train.git_state = git

    def test_fixed_epochs_keep_the_last_state_and_record_every_epoch(self):
        config = train.parse_config(["epochs=3", "batch=4", "stop=fixed"])
        _, result = train.train_run(self.data, "0-0", config, log=lambda _: None)
        self.assertEqual(result["epoch"], 3)
        self.assertEqual([h["epoch"] for h in result["history"]], [1, 2, 3])
        self.assertEqual(result["otherCh"], result["history"][-1]["otherCh"])

    def test_mirrored_column(self):
        features = self.data.dir
        rows = np.fromfile(features / "run-0-0.i32", dtype="<i4").reshape(-1, 6)
        mirror = np.where(np.arange(len(rows)) % 2, -1, 11)
        wide = np.column_stack([rows[:, :5], mirror, rows[:, 5]])
        wide.astype("<i4").tofile(features / "run-full.i32")
        self.data.meta["columns"] = 7
        self.data.meta["runs"] = [
            {"run": "full-16", "rows": 8, "file": "run-full.i32", "seed": 16},
            {"run": "full-17", "rows": 8, "file": "run-full.i32", "seed": 17},
        ]
        state = lambda run, extra: train.train_run(
            self.data,
            run,
            train.parse_config(["epochs=2", "batch=4", "stop=fixed", *extra]),
            log=lambda _: None,
        )[0].state_dict()
        off, on = state("full-16", []), state("full-16", ["mirror=true"])
        other_seed = state("full-17", ["mirror=true"])
        differs = lambda a, b: any(not torch.equal(a[k], b[k]) for k in a)
        self.assertTrue(differs(off, on))
        self.assertTrue(differs(on, other_seed))
        # Without validation pairs only a fixed number of epochs works.
        with self.assertRaises(SystemExit):
            train.train_run(self.data, "full-16", train.parse_config(["epochs=1"]))

    def test_score_all_runs_the_test_once(self):
        base, root = train.BASE, train.ROOT
        train.BASE = train.ROOT = self.root
        git = train.git_state
        train.git_state = lambda: {"commit": "x", "dirty": False}
        try:
            args = Namespace(name="m", set=["epochs=1", "batch=4"], runs=None, verbose=False)
            train.command_train(args, self.data)
            score = Namespace(name="again", split="test", models="model/m")
            train.command_score_all(score, self.data)
            lines = (self.root / "model/again/test-all-scores.jsonl").read_text().split()
            self.assertTrue(lines)
            with self.assertRaises(SystemExit):
                train.command_score_all(score, self.data)
        finally:
            train.BASE, train.ROOT = base, root
            train.git_state = git

    def test_stale_pairs_are_refused(self):
        (self.root / "pairs.jsonl").write_text("{}\n")
        with self.assertRaises(SystemExit):
            train.Data(self.root / "features")


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]])
