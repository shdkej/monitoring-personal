import subprocess
import unittest
from pathlib import Path

import yaml


ROOT = Path(__file__).resolve().parents[1]


class YaceCollectionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        rendered = subprocess.check_output(["kubectl", "kustomize", str(ROOT)], text=True)
        cls.resources = {
            (obj["kind"], obj["metadata"]["name"]): obj
            for obj in yaml.safe_load_all(rendered)
        }

    def test_fast_collector_keeps_only_the_three_requested_lambda_metrics(self):
        cm = self.resources["ConfigMap", "yace-prometheus-yet-another-cloudwatch-exporter"]
        config = yaml.safe_load(cm["data"]["config.yml"])
        jobs = {job["type"]: job for job in config["discovery"]["jobs"]}
        self.assertEqual(set(jobs), {"AWS/Lambda", "AWS/DynamoDB", "AWS/RUM"})
        for job in jobs.values():
            self.assertEqual((job["regions"], job["period"], job["length"]), (["ap-northeast-2"], 600, 600))
        self.assertEqual({m["name"]: m["statistics"] for m in jobs["AWS/Lambda"]["metrics"]},
                         {name: ["Sum"] for name in ["Invocations", "Errors", "Throttles"]})
        self.assertEqual(set(config), {"apiVersion", "discovery"})

    def test_dedicated_endpoint_scrapes_only_seoul_s3_every_twelve_hours(self):
        pod = self.resources["Deployment", "yace-s3"]["spec"]["template"]
        container, = pod["spec"]["containers"]
        self.assertIn("--scraping-interval=43200", container["args"])
        volume, = pod["spec"]["volumes"]
        config = yaml.safe_load(self.resources["ConfigMap", volume["configMap"]["name"]]["data"]["config.yml"])
        self.assertEqual(set(config), {"apiVersion", "customNamespace"})
        job, = config["customNamespace"]
        self.assertEqual((job["name"], job["namespace"], job["regions"]), ("s3-storage", "AWS/S3", ["ap-northeast-2"]))
        self.assertEqual((job["period"], job["length"], job["addCloudwatchTimestamp"]), (86400, 259200, False))
        self.assertEqual({m["name"] for m in job["metrics"]}, {"BucketSizeBytes", "NumberOfObjects"})
        service = self.resources["Service", "yace-s3"]
        monitor = self.resources["ServiceMonitor", "yace-s3"]
        self.assertLessEqual(service["spec"]["selector"].items(), pod["metadata"]["labels"].items())
        self.assertLessEqual(monitor["spec"]["selector"]["matchLabels"].items(), service["metadata"]["labels"].items())
        self.assertNotEqual(service["metadata"]["labels"].get("app.kubernetes.io/instance"), "yace")
        self.assertEqual(monitor["spec"]["endpoints"], [{"port": "http", "path": "/metrics", "interval": "15m"}])
