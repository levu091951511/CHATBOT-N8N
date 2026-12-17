"""Read local documents only; no embeddings or vector database."""
import base64, binascii, io, json, os, re, sys, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePath

MAX_FILE=8*1024*1024
MAX_TEXT=48000
BOT=re.compile(r"^[A-Za-z0-9_-]{1,80}$")
EXTENSIONS={".txt",".md",".csv",".docx",".pdf"}

class ApiError(Exception):
    def __init__(self,status,message):
        super().__init__(message)
        self.status=status

def bad(message):
    raise ApiError(400,message)

def extract_file(filename, encoded):
    if not isinstance(encoded,str) or len(encoded)>((MAX_FILE+2)//3)*4:
        raise ApiError(413,"Tệp quá lớn (tối đa 8 MB).")
    try:
        raw=base64.b64decode(encoded,validate=True)
    except (binascii.Error,ValueError):
        bad("Dữ liệu file không hợp lệ.")
    if not raw or len(raw)>MAX_FILE:
        bad("File trống hoặc quá lớn.")
    ext=PurePath(filename).suffix.lower()
    if ext in (".txt",".md",".csv"):
        try:
            return raw.decode("utf-8-sig")
        except UnicodeError:
            bad("Hãy lưu file văn bản ở UTF-8.")
    if ext==".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                files=z.infolist()
                if len(files)>3000 or sum(x.file_size for x in files)>32*1024*1024:
                    bad("DOCX có cấu trúc hoặc kích thước giải nén không hợp lệ.")
                xml=z.read("word/document.xml")
            # OOXML document text; reject DTD/entity declarations, parse only document.xml.
            if b'<!DOCTYPE' in xml.upper() or b'<!ENTITY' in xml.upper():
                bad("DOCX có XML không được hỗ trợ.")
            root=ET.fromstring(xml)
            ns="{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
            return "\n".join("".join(t.text or "" for t in p.iter(ns+"t")) for p in root.iter(ns+"p"))
        except (zipfile.BadZipFile,KeyError,ET.ParseError,RuntimeError):
            bad("Không thể đọc DOCX.")
    if ext==".pdf":
        try:
            from pypdf import PdfReader
            reader=PdfReader(io.BytesIO(raw))
            if reader.is_encrypted:
                bad("PDF được mã hóa; hãy giải mã trước khi nạp.")
            if len(reader.pages)>120:
                bad("PDF tối đa 120 trang mỗi lần. Hãy chia file.")
            pages=[]; count=0
            for page in reader.pages:
                t=page.extract_text() or ""
                count+=len(t)
                if count>MAX_TEXT:
                    bad("Tài liệu nhiều văn bản quá; hãy chia thành các phần tối đa 48.000 ký tự.")
                if t.strip(): pages.append(t)
            return "\n\n".join(pages)
        except ApiError:
            raise
        except Exception:
            bad("Không đọc được PDF. PDF ảnh cần OCR trước.")
    bad("Chỉ hỗ trợ PDF, DOCX, TXT, MD, CSV hoặc dán nội dung text.")

def normalize_text(text):
    if not isinstance(text,str): bad("Nội dung không hợp lệ.")
    text=text.replace("\r\n","\n").replace("\r","\n").replace("\x00","")
    text=re.sub(r"[\t ]+"," ",text)
    text=re.sub(r"\n{3,}","\n\n",text).strip()
    if len(text)>MAX_TEXT: bad("Nội dung vượt 48.000 ký tự; hãy chia thành nhiều tài liệu.")
    if not text: bad("Không tìm thấy đủ văn bản. File scan cần OCR trước.")
    return text

def load_knowledge(root, bot, max_chars):
    if not isinstance(bot,str) or not BOT.fullmatch(bot) or bot.startswith("."):
        bad("botId không hợp lệ.")
    if not (1 <= max_chars <= 48000):
        bad("Giới hạn tri thức không hợp lệ.")
    root=Path(root).resolve(strict=True)
    if not root.is_dir(): bad("Thư mục tri thức không tồn tại.")
    docs=[]
    used=0
    # common and bot-specific direct children only. No recursion or symlink traversal.
    for scope in dict.fromkeys(("common",bot)):
        directory=root/scope
        if directory.is_symlink(): bad("Không hỗ trợ symlink.")
        if not directory.exists(): continue
        if not directory.is_dir(): bad("Phạm vi tri thức phải là thư mục.")
        for path in sorted(directory.iterdir(),key=lambda p:p.name.casefold()):
            if path.suffix.lower() not in EXTENSIONS: continue
            if path.is_symlink() or not path.is_file(): bad("Chỉ hỗ trợ tệp thường.")
            if len(docs)>=40: bad("Tối đa 40 tài liệu cho mỗi chatbot.")
            try:
                with path.open("rb") as f:
                    raw=f.read(MAX_FILE+1)
                if len(raw)>MAX_FILE: bad("Tệp vượt 8 MB.")
                text=normalize_text(extract_file(path.name,base64.b64encode(raw).decode("ascii")))
            except (ApiError, OSError) as exc:
                bad(f"{scope}/{path.name}: {exc}")
            used+=len(text)+len(scope)+len(path.name)+32
            if used>max_chars: bad(f"Tổng tri thức vượt {max_chars} ký tự. Hãy rút gọn hoặc chia theo botId.")
            docs.append({"source":f"{scope}/{path.name}","text":text})
    return {"ok":True,"documents":docs,"totalChars":used}

if __name__=="__main__":
    try:
        result=load_knowledge(sys.argv[1],sys.argv[2],int(sys.argv[3]))
        print(json.dumps(result,ensure_ascii=False))
    except (ApiError,OSError,ValueError) as exc:
        print(json.dumps({"ok":False,"error":str(exc)},ensure_ascii=False))
        sys.exit(1)
