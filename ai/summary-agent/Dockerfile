# summary-agent — mock backend image (the default, demo path).
# The real model backend (SUMMARY_BACKEND=model) needs llama-cpp-python plus the pipeline under
# `ai/models/summarization of content/`, which lives outside this build context — run that on the
# host or build a dedicated image. See README.md.
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

CMD ["python", "agent.py"]
