import tempfile, unittest, sys, zipfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from knowledge_reader import load_knowledge,ApiError

class KnowledgeTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.root=Path(self.tmp.name)
        for scope in ('common','portal','other'):
            (self.root/scope).mkdir()
    def tearDown(self):self.tmp.cleanup()
    def test_scope_and_update(self):
        (self.root/'common'/'faq.txt').write_text('Mã MOCK-2719',encoding='utf-8')
        (self.root/'portal'/'portal.md').write_text('Portal 123',encoding='utf-8')
        (self.root/'other'/'other.txt').write_text('Other secret',encoding='utf-8')
        result=load_knowledge(self.root,'portal',48000)
        self.assertEqual([x['source'] for x in result['documents']],['common/faq.txt','portal/portal.md'])
        (self.root/'common'/'faq.txt').write_text('Mã MOCK-5555',encoding='utf-8')
        self.assertIn('5555',load_knowledge(self.root,'portal',48000)['documents'][0]['text'])
        (self.root/'common'/'faq.txt').unlink()
        self.assertEqual(load_knowledge(self.root,'unconfigured',48000)['documents'],[])
    def test_docx_and_pdf(self):
        with zipfile.ZipFile(self.root/'common'/'demo.docx','w') as z:
            z.writestr('word/document.xml','<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>DOCX demo</w:t></w:r></w:p></w:body></w:document>')
        from pypdf import PdfWriter
        from pypdf.generic import DictionaryObject,NameObject,DecodedStreamObject
        w=PdfWriter();page=w.add_blank_page(width=612,height=792)
        font=DictionaryObject({NameObject("/Type"):NameObject("/Font"),NameObject("/Subtype"):NameObject("/Type1"),NameObject("/BaseFont"):NameObject("/Helvetica")})
        page[NameObject("/Resources")]=DictionaryObject({NameObject("/Font"):DictionaryObject({NameObject("/F1"):w._add_object(font)})})
        stream=DecodedStreamObject();stream.set_data(b"BT /F1 12 Tf 72 720 Td (PDF demo) Tj ET");page[NameObject("/Contents")]=w._add_object(stream)
        w.write(self.root/'portal'/'demo.pdf')
        result=load_knowledge(self.root,'portal',48000)
        self.assertEqual([x['text'] for x in result['documents']],['DOCX demo','PDF demo'])
    def test_traversal_symlink_and_limits(self):
        with self.assertRaises(ApiError):load_knowledge(self.root,'../other',48000)
        (self.root/'common'/'test.txt').write_text('x'*100,encoding='utf-8')
        with self.assertRaises(ApiError):load_knowledge(self.root,'portal',20)
        (self.root/'outside.txt').write_text('secret',encoding='utf-8')
        (self.root/'portal'/'symlink.txt').symlink_to(self.root/'outside.txt')
        with self.assertRaises(ApiError):load_knowledge(self.root,'portal',48000)
    def test_invalid_file_is_not_silently_ignored(self):
        (self.root/'common'/'bad.docx').write_bytes(b'bad file')
        with self.assertRaisesRegex(ApiError,'bad.docx'):load_knowledge(self.root,'portal',48000)

if __name__=='__main__':unittest.main(verbosity=2)
