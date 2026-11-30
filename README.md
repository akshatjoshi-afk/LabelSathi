# Label Saathi

Indian Legal Metrology (Packaged Commodities) Rules, 2011 compliance scanner powered by Amazon Rekognition DetectText and AWS Serverless.

> **Note on text detection**: Text detection uses Amazon Rekognition DetectText, which is tuned for text in photos, so the app splits the photo into strips to maximize reading accuracy.

## Project Structure

- `frontend/` — React 18 + Vite + Tailwind CSS + `lucide-react` SPA
- `backend/` — Python 3.12 AWS Lambda handlers (`analyze.py`, `explain.py`, `speak.py`, `shared/rules_engine.py`)
- `rules/` — Deterministic compliance rules (`rules.json`)
- `tests/` — `pytest` unit tests and sample fixtures
- `infra/` — AWS SAM template (`template.yaml`)
- `docs/` — Architecture documentation (`architecture.md`)

## Local Setup & Testing

### 1. Run Backend Unit Tests

```bash
pip install pytest
pytest tests/
```

### 2. Run Frontend Locally

```bash
cd frontend
npm install
VITE_API_URL=https://your-api-id.execute-api.ap-south-1.amazonaws.com npm run dev
```

### 3. Deploy Infrastructure with AWS SAM

```bash
cd infra
sam build
sam deploy --guided
```

After deployment, build the frontend with the `ApiUrl` output and sync `frontend/dist/` to the private S3 bucket.
