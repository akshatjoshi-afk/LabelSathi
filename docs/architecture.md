# Label Saathi Architecture

Label Saathi is a serverless compliance scanner for the **Indian Legal Metrology (Packaged Commodities) Rules, 2011**.

## Design Guardrails

- **No AWS SDK/credentials in the browser**: The React SPA calls only the API Gateway HTTP API.
- **In-memory OCR & rules evaluation**: Label images and Rekognition OCR text are never stored.
- **Deterministic verdicts**: `rules/rules.json` + `backend/shared/rules_engine.py` exclusively determine `PASS`, `POSSIBLE_VIOLATION`, `NEEDS_HUMAN_CHECK`, and `NOT_APPLICABLE`.
- **Bedrock rewording only**: Amazon Bedrock rewords existing findings for clarity without deciding verdicts.
- **Private S3 + CloudFront OAC**: Static assets are served from a private S3 bucket via CloudFront Origin Access Control.

## System Diagram

```mermaid
flowchart LR
    User["User Browser (React 18 + Vite)"] -->|HTTPS| CF["CloudFront (OAC)"]
    CF -->|Private S3| S3["S3 Bucket (Static Frontend)"]
    User -->|POST /analyze, /explain, /speak, GET /stats| APIGW["API Gateway HTTP API"]

    APIGW -->|POST /analyze| Analyze["Lambda: analyze (512MB, 15s)"]
    Analyze -->|DetectText| Rekognition["Amazon Rekognition"]
    Analyze -->|Deterministic Check| Rules["rules/rules.json"]
    Analyze -->|UpdateItem (Anonymous Counters)| DDB["DynamoDB: ScanStats"]

    APIGW -->|POST /explain, GET /stats| Explain["Lambda: explain (256MB, 15s)"]
    Explain -->|InvokeModel| Bedrock["Amazon Bedrock"]
    Explain -->|GetItem / PutItem / Query| DDB

    APIGW -->|POST /speak| Speak["Lambda: speak (256MB, 10s)"]
    Speak -->|SynthesizeSpeech| Polly["Amazon Polly"]
```
