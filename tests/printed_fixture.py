"""A small text PDF produced locally. No renderer, fonts or network needed to build it."""
from pathlib import Path


def write_pdf(path,rotate=False):
    rows=[
        ['A comparison of study routines', 'Abstract',
         'A class compared two study methods. One group reread the lessons.',
         'A second group practiced retrieval. The test took place one week later.',
         '1 Introduction',
         'All students took the same course. Students chose their practice method.',
         'Both groups used the same material. They had equal study time.'],
        ['2 Results',
         'Mean scores were 8.1 and 6.4 points. The groups differed by 1.7 points.',
         'Retrieval scores were higher. The sample was small.',
         '3 Discussion',
         'Prior knowledge could explain the difference. A randomized trial is needed.',
         'The result concerns recall. Transfer to another task was never measured.'],
    ]
    objects=['<< /Type /Catalog /Pages 2 0 R >>',
             '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>']
    for i,lines in enumerate(rows):
        stream=''.join(f'BT /F1 11 Tf 72 {716-32*j} Td ({s}) Tj ET\n' for j,s in enumerate(lines))
        rot=90 if rotate and i else 0
        objects.extend([f'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /CropBox [16 12 596 772] '
                        f'/Rotate {rot} /Resources << /Font << /F1 7 0 R >> >> /Contents {4+2*i} 0 R >>',
                        f'<< /Length {len(stream)} >>\nstream\n{stream}endstream'])
    objects.append('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
    doc,table='%PDF-1.4\n','0000000000 65535 f \n'
    for i,obj in enumerate(objects,1):
        table+=f'{len(doc):010d} 00000 n \n'
        doc+=f'{i} 0 obj\n{obj}\nendobj\n'
    n=len(objects)+1
    doc+=f'xref\n0 {n}\n{table}trailer\n<< /Root 1 0 R /Size {n} >>\nstartxref\n{len(doc)}\n%%EOF\n'
    Path(path).write_bytes(doc.encode('ascii'))
