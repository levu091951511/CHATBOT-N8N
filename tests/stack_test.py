"""Static Compose validation and bootstrap smoke test (no Docker daemon required)."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
try:
    import yaml
except ImportError as exc:
    raise SystemExit("Optional stack test requires PyYAML: python -m pip install pyyaml") from exc
ROOT = Path(__file__).resolve().parent.parent

class StackTests(unittest.TestCase):
    def test_compose_wiring(self):
        compose = yaml.safe_load((ROOT/"compose.yaml").read_text())
        sv = compose["services"]
        self.assertEqual(set(sv), {"postgres","n8n","task-runners","chatbot-widget"})
        self.assertNotIn("ports", sv["postgres"])
        self.assertNotIn("ports", sv["task-runners"])
        self.assertEqual(sv["n8n"]["environment"]["DB_POSTGRESDB_HOST"],"postgres")
        self.assertEqual(sv["n8n"]["environment"]["DB_POSTGRESDB_USER"],"n8n")
        self.assertEqual(sv["n8n"]["environment"]["DB_POSTGRESDB_PASSWORD"],"${N8N_DB_PASSWORD:?Run start.cmd or start.sh first}")
        self.assertEqual("http://n8n:5678/webhook/embed-chat-direct",sv["chatbot-widget"]["environment"]["N8N_WEBHOOK_URL"])
        self.assertEqual(sv["chatbot-widget"]["volumes"],["./knowledge:/knowledge:ro"])
        self.assertNotIn("8090",str(sv["chatbot-widget"]["ports"]))
        self.assertEqual(set(compose["volumes"]),{"postgres_data","n8n_data"})
        self.assertEqual(sv["n8n"]["environment"]["EXECUTIONS_MODE"],"regular")
        self.assertEqual(sv["task-runners"]["environment"]["N8N_RUNNERS_TASK_BROKER_URI"],"http://n8n:5679")
        self.assertTrue(compose["networks"]["database"]["internal"])
        self.assertTrue(compose["networks"]["runner"]["internal"])
        self.assertEqual(sv["postgres"]["networks"],["database"])
        self.assertEqual(sv["task-runners"]["networks"],["runner"])
        self.assertEqual(sv["chatbot-widget"]["networks"],["application"])
        self.assertIn("postgres_data:/var/lib/postgresql/data",sv["postgres"]["volumes"])
        self.assertIn("n8n_data:/home/node/.n8n",sv["n8n"]["volumes"])
        for service in sv.values():
            for dependency in service.get("depends_on",{}): self.assertIn(dependency,sv)
            for net in service.get("networks",[]): self.assertIn(net,compose["networks"])
        print("Compose wiring verified (static only)")
    def test_bootstrap_preserves_secrets(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            for fname in (".env.example","start.sh"): shutil.copy(ROOT/fname,base/fname)
            fake=base/"docker"
            fake.write_text("#!/bin/sh\nprintf '%s\\n' \"$*\" >> docker_calls.log\n")
            fake.chmod(0o755)
            env=dict(os.environ);env["PATH"]=str(base)+os.pathsep+env["PATH"]
            result=subprocess.run(["sh","start.sh"],cwd=base,env=env,capture_output=True,text=True,check=True)
            data=(base/".env").read_text()
            values=[re.search(rf"^{key}=([0-9a-f]{{64}})$",data,re.M).group(1) for key in ["POSTGRES_ADMIN_PASSWORD","N8N_DB_PASSWORD","N8N_ENCRYPTION_KEY","N8N_RUNNERS_AUTH_TOKEN"]]
            self.assertEqual(len(set(values)),4)
            self.assertNotIn("__GENERATE_",data)
            for v in values:self.assertNotIn(v,result.stdout)
            subprocess.run(["sh","start.sh"],cwd=base,env=env,check=True,capture_output=True)
            self.assertEqual(data,(base/".env").read_text())
            self.assertEqual((base/"docker_calls.log").read_text().count("compose up -d --build --remove-orphans"),2)
            self.assertEqual((base/".env").stat().st_mode & 0o777,0o600)
    def test_refuses_new_secrets_if_volume_exists(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp)
            for fname in (".env.example","start.sh"): shutil.copy(ROOT/fname,base/fname)
            fake=base/"docker";fake.write_text("#!/bin/sh\necho internal-chatbot_postgres_data\n");fake.chmod(0o755)
            env=dict(os.environ);env["PATH"]=str(base)+os.pathsep+env["PATH"];env["COMPOSE_PROJECT_NAME"]="internal-chatbot"
            result=subprocess.run(["sh","start.sh"],cwd=base,env=env,capture_output=True,text=True)
            self.assertNotEqual(result.returncode,0)
            self.assertFalse((base/".env").exists())
    def test_no_secrets_in_distribution(self):
        self.assertFalse((ROOT/".env").exists())
        text=(ROOT/".env.example").read_text()
        self.assertEqual(text.count("__GENERATE_"),4)
        self.assertIn(".env",(ROOT/".dockerignore").read_text())

if __name__ == "__main__": unittest.main(verbosity=2)
