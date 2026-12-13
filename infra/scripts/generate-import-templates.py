"""
Gera os modelos de planilha do Importador Inteligente (XLSX com aba de instruções + CSV).
Uso: python infra/scripts/generate-import-templates.py
Saída: apps/backend/assets/import-templates/
Os cabeçalhos são reconhecidos automaticamente pelo importador (teste: templates.unit.spec.ts).
"""
import csv
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

OUT = Path(__file__).resolve().parents[2] / "apps" / "backend" / "assets" / "import-templates"
FONT = "Arial"
REQ_FILL = PatternFill("solid", start_color="FFF2CC")  # obrigatório
OPT_FILL = PatternFill("solid", start_color="DDEBF7")  # opcional
HEAD_FONT = Font(name=FONT, bold=True)
BODY_FONT = Font(name=FONT)

# (cabeçalho, obrigatório?, explicação, formato)
COLS = {
    "Handle": (False, "Identificador do produto na URL. Linhas com o mesmo Handle viram variantes do mesmo produto. Se vazio, é gerado a partir do Nome.", "texto sem espaços: camiseta-basica"),
    "Nome": (True, "Nome do produto exibido na loja.", "texto, até 255 caracteres"),
    "Descrição resumida": (False, "Frase curta exibida abaixo do nome.", "texto, até 255 caracteres"),
    "Descrição": (False, "Descrição completa do produto.", "texto livre"),
    "Status": (False, "publicado ou rascunho. Se vazio, o produto entra como rascunho.", "publicado | rascunho"),
    "Categoria": (False, "Categoria já cadastrada na loja. Use > para subcategoria.", "Roupas > Camisetas"),
    "Coleção": (False, "Coleção já cadastrada na loja.", "Verão"),
    "SKU": (True, "Código único da variante. É o identificador usado nas atualizações.", "letras, números, - . _ /"),
    "Código de barras": (False, "EAN/GTIN, se houver.", "7891234567890"),
    "Opção 1 nome": (False, "Nome da 1ª opção de variação (obrigatório para produtos com variantes).", "Tamanho"),
    "Opção 1 valor": (False, "Valor da 1ª opção nesta linha.", "P"),
    "Opção 2 nome": (False, "Nome da 2ª opção (opcional).", "Cor"),
    "Opção 2 valor": (False, "Valor da 2ª opção nesta linha.", "Preta"),
    "Preço": (True, "Preço de venda em reais.", "59,90 (vírgula ou ponto decimal)"),
    "Custo": (False, "Custo interno (não aparece na loja).", "25,00"),
    "Estoque": (False, "Quantidade disponível no estoque principal. Se vazio, 0.", "número inteiro: 10"),
    "Peso (g)": (False, "Peso em gramas, usado no cálculo de frete.", "300"),
    "Comprimento (cm)": (False, "Comprimento da embalagem em cm.", "30"),
    "Largura (cm)": (False, "Largura da embalagem em cm.", "20"),
    "Altura (cm)": (False, "Altura da embalagem em cm.", "5"),
    "Imagens": (False, "URLs (http/https) ou nomes de arquivo do ZIP de imagens, separados por |. A primeira é a principal. Sem esta coluna, o ZIP é associado pelo nome do arquivo = SKU ou handle (ex.: CAM-P-PR.jpg, CAM-P-PR-2.jpg).", "foto.jpg | https://site.com/foto2.jpg"),
    "Título SEO": (False, "Título para buscadores (até 70 caracteres).", "Camiseta Básica de Algodão"),
    "Descrição SEO": (False, "Descrição para buscadores (até 320 caracteres).", "Camiseta 100% algodão..."),
}

TEMPLATES = {
    "produtos-simples": {
        "title": "Produtos simples (sem variações)",
        "mode": "Criar novos produtos",
        "cols": ["Nome", "SKU", "Preço", "Estoque", "Descrição resumida", "Descrição", "Status", "Categoria",
                 "Código de barras", "Custo", "Peso (g)", "Comprimento (cm)", "Largura (cm)", "Altura (cm)",
                 "Imagens", "Título SEO", "Descrição SEO"],
        "rows": [
            ["Caneca de Cerâmica 350 ml", "CAN-350-BR", "39,90", 25, "Caneca branca clássica", "Caneca de cerâmica esmaltada, 350 ml, pode ir ao micro-ondas.", "publicado", "Casa > Cozinha", "7890000000017", "14,50", 380, 12, 9, 10, "CAN-350-BR.jpg | CAN-350-BR-2.jpg", "Caneca de Cerâmica 350 ml", "Caneca branca de cerâmica, 350 ml."],
            ["Garrafa Térmica 500 ml", "GAR-500-PT", "89,90", 12, "Mantém a temperatura por 12 h", "Garrafa térmica de aço inox, parede dupla.", "rascunho", "Casa > Cozinha", "", "41,00", 420, 26, 8, 8, "", "", ""],
        ],
        "notes": ["Uma linha = um produto.", "Para produtos com tamanhos ou cores, use o modelo de variantes."],
    },
    "produtos-com-variantes": {
        "title": "Produtos com variantes (tamanho, cor...)",
        "mode": "Criar novos produtos / Criar e atualizar",
        "cols": ["Handle", "Nome", "Descrição", "Status", "Categoria", "SKU", "Opção 1 nome", "Opção 1 valor",
                 "Opção 2 nome", "Opção 2 valor", "Preço", "Estoque", "Peso (g)", "Imagens"],
        "rows": [
            ["camiseta-basica", "Camiseta Básica", "Camiseta 100% algodão.", "publicado", "Roupas > Camisetas", f"CAM-{t}-{c[:2].upper()}", "Tamanho", t, "Cor", c, "59,90", q, 180, "camiseta-basica.jpg" if (t, c) == ("P", "Preta") else ""]
            for c in ["Preta", "Branca"] for t, q in [("P", 10), ("M", 15), ("G", 8)]
        ],
        "notes": [
            "Uma linha = uma variante. Linhas com o mesmo Handle formam um único produto.",
            "Todas as variantes de um produto devem usar as mesmas opções (ex.: Tamanho e Cor).",
            "Cada variante tem SKU, preço e estoque próprios.",
            "Imagens são do produto: basta informar em uma das linhas (ou enviar um ZIP com arquivos nomeados pelo SKU/handle).",
        ],
    },
    "atualizacao-estoque": {
        "title": "Atualização de estoque",
        "mode": "Atualizar somente estoque",
        "cols": ["SKU", "Estoque"],
        "rows": [["CAM-P-PR", 12], ["CAM-M-PR", 0], ["CAN-350-BR", 40]],
        "notes": ["Só o estoque é alterado. Nome, descrição, preço e imagens não mudam.", "O SKU precisa existir na loja."],
    },
    "atualizacao-precos": {
        "title": "Atualização de preços",
        "mode": "Atualizar somente preços",
        "cols": ["SKU", "Preço"],
        "rows": [["CAM-P-PR", "64,90"], ["CAM-M-PR", "64,90"], ["CAN-350-BR", "42,00"]],
        "notes": ["Só o preço é alterado.", "O SKU precisa existir na loja."],
    },
}

REQUIRED_BY_MODE = {"atualizacao-estoque": {"SKU", "Estoque"}, "atualizacao-precos": {"SKU", "Preço"}}


def build(name: str, t: dict) -> None:
    wb = Workbook()
    ws = wb.active
    ws.title = "Produtos"
    required = REQUIRED_BY_MODE.get(name, {c for c in t["cols"] if COLS[c][0]})
    for i, col in enumerate(t["cols"], start=1):
        cell = ws.cell(row=1, column=i, value=col)
        cell.font = HEAD_FONT
        cell.fill = REQ_FILL if col in required else OPT_FILL
        cell.comment = Comment(f"{COLS[col][1]}\nFormato: {COLS[col][2]}", "Importador")
        ws.column_dimensions[get_column_letter(i)].width = max(14, min(40, len(col) + 6))
    for r, row in enumerate(t["rows"], start=2):
        for c, v in enumerate(row, start=1):
            cell = ws.cell(row=r, column=c, value=v)
            cell.font = BODY_FONT
            if t["cols"][c - 1] in ("SKU", "Código de barras", "Preço", "Custo"):
                cell.number_format = "@"  # texto: preserva zeros à esquerda e vírgula decimal
    ws.freeze_panes = "A2"

    info = wb.create_sheet("Instruções")
    info.column_dimensions["A"].width = 24
    info.column_dimensions["B"].width = 70
    info.column_dimensions["C"].width = 34
    lines = [
        (t["title"], "", ""),
        ("Modo de importação sugerido", t["mode"], ""),
        ("", "", ""),
        ("Como usar", "1. Apague as linhas de exemplo da aba Produtos e preencha com seus produtos.", ""),
        ("", "2. Salve como .xlsx ou .csv e envie em Produtos > Importador.", ""),
        ("", "3. Confira o mapeamento de colunas, revise a pré-visualização e corrija os erros indicados.", ""),
        ("", "4. Confirme. A importação roda em segundo plano e gera um relatório ao final.", ""),
        ("", "", ""),
        ("Legenda", "Cabeçalho amarelo = obrigatório. Cabeçalho azul = opcional.", ""),
        ("", "As linhas preenchidas são EXEMPLOS: substitua pelos seus dados.", ""),
        ("Imagens", "Envie um ZIP junto com a planilha. Nomeie cada foto com o SKU ou o handle do produto: CAM-P-PR.jpg (principal), CAM-P-PR-2.jpg, CAM-P-PR-3.jpg… Aceitos: JPEG, PNG, WebP, GIF, AVIF (até 10 MB cada).", ""),
        ("", "Você pode usar sua própria planilha: o importador reconhece nomes de coluna comuns (Valor, Código, Quantidade...).", ""),
    ] + [("Observação", n, "") for n in t["notes"]] + [("", "", ""), ("Coluna", "O que é", "Formato esperado")]
    lines += [(c, COLS[c][1] + (" (obrigatório)" if c in required else ""), COLS[c][2]) for c in t["cols"]]
    for r, (a, b, c) in enumerate(lines, start=1):
        for col, v in enumerate((a, b, c), start=1):
            cell = info.cell(row=r, column=col, value=v)
            cell.font = HEAD_FONT if (r == 1 or col == 1 or a == "Coluna") else BODY_FONT
            cell.alignment = Alignment(wrap_text=True, vertical="top")
    info["A1"].font = Font(name=FONT, bold=True, size=14)
    wb.save(OUT / f"{name}.xlsx")

    with open(OUT / f"{name}.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(t["cols"])
        w.writerows(t["rows"])


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for n, t in TEMPLATES.items():
        build(n, t)
        print("ok", n)
