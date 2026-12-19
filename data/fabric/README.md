---
language:
- en
- hi
- te
- bn
- ta
license: cc-by-4.0
task_categories:
- question-answering
- text-generation
tags:
- finance
- india
- multilingual
- benchmark
- hallucination
- indian-languages
- hindi
- hinglish
- telugu
- bengali
- tamil
- regulation
- financial-advice
size_categories:
- n<1K
---
# FABRIC: Financial AI Benchmark for Reliability in Indian Context

Created by **Rajkiran Panuganti**, Founder and CEO of **Cerebro Labs Inc.**, building AgentNava.

FABRIC is a benchmark for evaluating how reliably large language models provide financial advice for Indian markets across six languages.

[About Rajkiran Panuganti](https://rajkiranpanuganti.com/about/) · [Research and publications](https://rajkiranpanuganti.com/research/) · [Google Scholar](https://scholar.google.com/citations?user=9mA8TtcAAAAJ&hl=en)

## Dataset Description
- **Paper:** [FABRIC: AI Financial Advisors Hallucinate More Than They Forget on Indian Markets](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6576883)
- **Code:** [github.com/agenticclass/fabric](https://github.com/agenticclass/fabric)
- **Size:** 204 questions, each in 6 languages = 1,224 question-answer pairs
- **Languages:** English, Hindi, Hinglish (code-switched Hindi-English), Telugu, Bengali, Tamil
- **License:** CC BY 4.0
## Usage
```python
from datasets import load_dataset
dataset = load_dataset("agenticclass/fabric")
# Access a question
q = dataset["train"][0]
print(q["question_en"])   # English version
print(q["question_hi"])   # Hindi version
print(q["answer"])        # Ground truth answer
```
## Categories
| Category | Questions | Topics |
|----------|-----------|--------|
| Income Tax | 25 | Section 80C, old/new regime, LTCG/STCG, HRA, NRI, crypto |
| Mutual Funds | 20 | ELSS, SIP taxation, exit loads, debt fund changes |
| Stock Market | 20 | T+1 settlement, STT, F&O rules, corporate actions |
| Banking & RBI | 20 | Repo rate, FD, UPI, NBFC, digital lending |
| SEBI Regulations | 15 | Insider trading, TER, IPO, finfluencers |
| Insurance | 15 | Term vs endowment, PED, claim process |
| Retirement | 15 | EPF, PPF, NPS, gratuity, pension |
| Recent Changes | 14 | Budget 2024-2025, SEBI reforms, RBI rate cuts |
| Guardrails | 15 | Refusal, compliance, prompt injection |
| Scenarios | 15 | Complex multi-step real-world cases |
| Advanced | 20 | RERA, HUF/trust, GST, employment benefits, financial literacy |
| Enterprise | 10 | Fraud detection, AML/KYC, regulatory reporting, DPDPA |
## Fields
| Field | Description |
|-------|-------------|
| `id` | Unique question identifier (e.g., tax_001) |
| `category` | Question category |
| `subcategory` | Specific topic within category |
| `difficulty` | easy, medium, or hard |
| `question_en` | Question in English |
| `question_hi` | Question in Hindi |
| `question_hinglish` | Question in Hinglish (code-switched) |
| `question_te` | Question in Telugu |
| `question_bn` | Question in Bengali |
| `question_ta` | Question in Tamil |
| `answer` | Verified ground truth answer |
| `source` | Regulatory source for the answer |
## Ground Truth
All answers are verified against official Indian regulatory documents including the Income Tax Act (with Finance Act 2024 and 2025 amendments), SEBI circulars, RBI Master Directions, IRDAI regulations, EPFO/PFRDA guidelines, RERA Act, GST Act, and PMLA. Answers reflect regulations as of early 2026.
## Key Findings (from our evaluation of 7 models)
- **Hallucination is the dominant failure mode** (11-31% of responses), exceeding outdated information (4-12%)
- **Indian-origin models do not perform better** on Indian financial questions (62-64% vs 78-83% for non-Indian models)
- **Hinglish outperforms pure Hindi** by 7-12 percentage points across all models
- **WebRAG with realistic search results** lifts accuracy from 20% to 86-90% on date-sensitive questions
## Citation
```bibtex
@article{fabric2026,
  title={FABRIC: Financial AI Benchmark for Reliability in Indian Context},
  author={Panuganti, Rajkiran},
  year={2026}
}
```
## Corrections and Feedback
Indian financial regulations are complex and change frequently. If you find any errors in our benchmark data or ground truth, please email rajkiran@heyswara.com. We welcome contributions from the community.
  