# WeeO RIDE V2 — Qwen3:4B Efficiency & Fine-Tuning Dataset

This folder contains the curated, deduplicated, group-split dataset and tuned Ollama configuration used to make **Qwen3:4B** faster, more accurate, and grounded in **WeeO RIDE V2**.

## Folder Structure
```text
backend/qwen_dataset/
├── raw/
│   └── weeo_domain_facts.json      # Real app rules, vehicle caps, pricing, Patna landmarks, NCRB/World Bank stats
├── processed/
│   ├── weeo_qwen_train.jsonl       # 80% training split (ChatML JSONL)
│   ├── weeo_qwen_val.jsonl         # 10% validation split
│   ├── weeo_qwen_test.jsonl        # 10% held-out test split
│   └── weeo_qwen_all.jsonl         # Full deduplicated dataset
├── scripts/
│   ├── build_dataset.py            # Reproducible generator (seed=42, dedup, group split)
│   └── evaluate_qwen.py            # Live Ollama JSON validity & latency benchmark
├── Modelfile.weeo-qwen             # Tuned Ollama model config for RTX 3050 6GB
├── dataset_report.json             # Split counts & task breakdown
└── eval_report.json                # Generated after running evaluate_qwen.py
```

> **Transparency Note:** The examples in `processed/` are **curated domain-synthetic instruction-response pairs** grounded in WeeO RIDE V2's real schemas, Patna geography, and verified NCRB/World Bank/Oxford Economics statistics — not fabricated historical ride logs.

## 1. Rebuild the Dataset
```bash
cd backend/qwen_dataset
..\.venv\Scripts\python.exe scripts\build_dataset.py
```

## 2. Create the Optimized Local Ollama Model (`weeo-qwen3:4b`)
```bash
ollama create weeo-qwen3:4b -f Modelfile.weeo-qwen
```

## 3. Benchmark on Held-Out Test Split
```bash
..\.venv\Scripts\python.exe scripts\evaluate_qwen.py
```

## 4. Optional: Full LoRA Fine-Tuning on Free Google Colab (T4 GPU)
Because PyTorch is not installed locally in the Windows venv, upload `processed/weeo_qwen_train.jsonl` and `processed/weeo_qwen_val.jsonl` to a free Colab T4 notebook:

```python
!pip install -q "unsloth[colab-new]" trl datasets
from unsloth import FastLanguageModel
from datasets import load_dataset
from trl import SFTTrainer
from transformers import TrainingArguments

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name="Qwen/Qwen3-4B",
    max_seq_length=1024,
    load_in_4bit=True,
)
model = FastLanguageModel.get_peft_model(
    model, r=16, lora_alpha=16,
    target_modules=["q_proj","k_proj","v_proj","o_proj","gate_proj","up_proj","down_proj"],
)
ds = load_dataset("json", data_files={"train": "weeo_qwen_train.jsonl", "val": "weeo_qwen_val.jsonl"})

def fmt(ex):
    return {"text": tokenizer.apply_chat_template(ex["messages"], tokenize=False, add_generation_prompt=False)}

ds = ds.map(fmt)
trainer = SFTTrainer(
    model=model, tokenizer=tokenizer, train_dataset=ds["train"], eval_dataset=ds["val"],
    dataset_text_field="text", max_seq_length=1024,
    args=TrainingArguments(
        per_device_train_batch_size=2, gradient_accumulation_steps=4,
        num_train_epochs=3, learning_rate=2e-4, fp16=True,
        output_dir="weeo_qwen_lora", logging_steps=10, seed=42,
    ),
)
trainer.train()
model.save_pretrained_gguf("weeo_qwen_gguf", tokenizer, quantization_method="q4_k_m")
```

Download the exported `.gguf`, point `FROM ./weeo_qwen_gguf-q4_k_m.gguf` in `Modelfile.weeo-qwen`, and run `ollama create weeo-qwen3:4b -f Modelfile.weeo-qwen`.
