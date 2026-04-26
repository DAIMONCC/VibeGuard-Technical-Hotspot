# Data Model

## Watches File

`watches.json`

```json
{
  "version": 1,
  "updatedAt": "ISO-8601",
  "items": [
    {
      "id": "watch_...",
      "query": "Claude Code",
      "intervalMinutes": 15,
      "enabled": true,
      "lastCheckedAt": null,
      "createdAt": "ISO-8601",
      "notes": "optional"
    }
  ]
}
```

## Runs File

`runs.json`

```json
{
  "version": 1,
  "updatedAt": "ISO-8601",
  "items": [
    {
      "id": "run_...",
      "query": "AI coding",
      "status": "pending_analysis|completed|failed",
      "startedAt": "ISO-8601",
      "completedAt": null,
      "candidateCount": 12,
      "selectedCount": 8,
      "errors": [],
      "sourceStats": [],
      "skippedSources": [],
      "analysisTemplatePath": ".../analysis-run_....json",
      "analysisPromptPath": ".../analysis-run_....md",
      "candidates": []
    }
  ]
}
```

## Results File

`results.json`

```json
{
  "version": 1,
  "updatedAt": "ISO-8601",
  "items": [
    {
      "id": "result_...",
      "runId": "run_...",
      "query": "AI coding",
      "source": "Google News",
      "title": "...",
      "url": "https://...",
      "summary": "...",
      "reason": "...",
      "tags": ["ai-coding"],
      "urgency": 82,
      "confidence": 71,
      "relevanceScore": 86,
      "authenticityScore": 73,
      "isRelevant": true,
      "isAuthentic": true,
      "shouldNotify": true,
      "analysisMode": "claude-native",
      "createdAt": "ISO-8601"
    }
  ]
}
```

## Commit Payload Contract

`run-scan.mjs` generates a starter template. `commit-analysis.mjs` expects a JSON file shaped like this:

```json
{
  "summary": "run-level summary",
  "items": [
    {
      "externalId": "candidate external id",
      "source": "Google News",
      "title": "candidate title",
      "url": "https://...",
      "isRelevant": true,
      "isAuthentic": true,
      "shouldNotify": true,
      "urgency": 80,
      "confidence": 70,
      "relevanceScore": 85,
      "authenticityScore": 72,
      "summary": "short summary",
      "reason": "analysis reason",
      "tags": ["tag-1", "tag-2"]
    }
  ]
}
```
