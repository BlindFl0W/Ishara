import markdown
from weasyprint import HTML

md = """
# 📝 ملخص الاجتماع

## 📌 المواضيع الرئيسية
- 🔹 تجربة الخط
"""
html_content = f"""
<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="utf-8">
<style>
  body {{ font-family: sans-serif; text-align: right; margin: 2em; }}
</style>
</head>
<body>
{markdown.markdown(md)}
</body>
</html>
"""
HTML(string=html_content).write_pdf("test.pdf")
print("PDF created successfully!")
