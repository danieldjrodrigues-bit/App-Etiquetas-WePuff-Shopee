'use client';

import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { UploadCloud, FileText, Loader2, CheckCircle, AlertCircle, Download } from 'lucide-react';
import { GoogleGenAI, Type } from '@google/genai';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

const ai = new GoogleGenAI({ apiKey: process.env.NEXT_PUBLIC_GEMINI_API_KEY });

function wrapMixedText(paragraphs: any[][], maxWidth: number, fontSize: number): any[][] {
  const lines: any[][] = [];
  for (const paragraph of paragraphs) {
    let currentLine: any[] = [];
    let currentLineWidth = 0;

    for (const segment of paragraph) {
      const words = segment.text.split(' ');
      for (let i = 0; i < words.length; i++) {
        const word = words[i];
        if (i > 0) {
          const spaceWidth = segment.font.widthOfTextAtSize(' ', fontSize);
          if (currentLineWidth + spaceWidth <= maxWidth) {
            const lastSeg = currentLine[currentLine.length - 1];
            if (lastSeg && lastSeg.font === segment.font) {
              lastSeg.text += ' ';
            } else {
              currentLine.push({ text: ' ', font: segment.font });
            }
            currentLineWidth += spaceWidth;
          } else {
            if (currentLine.length > 0) lines.push(currentLine);
            currentLine = [];
            currentLineWidth = 0;
          }
        }

        if (word.length > 0) {
          const wordWidth = segment.font.widthOfTextAtSize(word, fontSize);
          if (currentLineWidth + wordWidth <= maxWidth) {
            const lastSeg = currentLine[currentLine.length - 1];
            if (lastSeg && lastSeg.font === segment.font) {
              lastSeg.text += word;
            } else {
              currentLine.push({ text: word, font: segment.font });
            }
            currentLineWidth += wordWidth;
          } else {
            if (currentLine.length > 0) lines.push(currentLine);
            currentLine = [{ text: word, font: segment.font }];
            currentLineWidth = wordWidth;
          }
        }
      }
    }
    if (currentLine.length > 0) {
      lines.push(currentLine);
    }
  }
  return lines;
}

export default function Home() {
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelection(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelection(e.target.files[0]);
    }
  };

  const handleFileSelection = (selectedFile: File) => {
    if (selectedFile.type !== 'application/pdf') {
      setError('Por favor, selecione um arquivo PDF válido.');
      return;
    }
    setFile(selectedFile);
    setError(null);
    setDownloadUrl(null);
  };

  const processFile = async () => {
    if (!file) return;

    setIsProcessing(true);
    setError(null);
    setDownloadUrl(null);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const base64Data = Buffer.from(arrayBuffer).toString('base64');

      const prompt = `Você é o motor de processamento de dados de um aplicativo logístico da fábrica "WePuff". Seu objetivo é analisar arquivos PDF de etiquetas de envio geradas em massa pela Shopee (formato A4, duas etiquetas por página) e preparar os dados para a recriação de um novo PDF otimizado para impressoras térmicas (100x150mm).

### CONTEXTO DE ENTRADA:
O usuário fará o upload de um PDF contendo:
1. Múltiplas etiquetas de envio da Shopee. Cada etiqueta possui um código de "Pedido" (Ex: Pedido: 26031573X037P4).
2. Sessões chamadas "Checklist de carregamento", que contêm o "ID Pedido" correspondente e os dados exatos do que deve ser embalado: "Produto", "Variação" e "Quantidade".

### OBJETIVO E REGRAS DE SAÍDA:
Sua tarefa é processar o documento de entrada e extrair os dados para um objeto JSON perfeitamente estruturado.

Para cada pedido encontrado no documento de entrada, você deve extrair e correlacionar os dados:
1. Identifique cada etiqueta de envio e extraia o número do "Pedido".
2. Varra o documento para encontrar o "Checklist de carregamento" onde o "ID Pedido" seja idêntico ao "Pedido" da etiqueta.
3. Do checklist correspondente, extraia os valores de: Produto, Variação e Quantidade.

### FORMATO DE RESPOSTA OBRIGATÓRIO (JSON):
Retorne APENAS um objeto JSON válido contendo uma lista de pedidos, seguindo esta estrutura:

{
  "pedidos": [
    {
      "numero_pedido": "26031573X037P4",
      "produto": "Puft Bola Grande Com Enchimento Conforto Decoração Quarto Almofadão",
      "variacao": "Branco com preto",
      "quantidade": "1"
    }
  ]
}

Caso um checklist não tenha variação listada, retorne uma string vazia em "variacao".
É EXTREMAMENTE IMPORTANTE que a lista de pedidos esteja na EXATA ORDEM VISUAL em que as etiquetas aparecem no PDF (lendo da esquerda para a direita, e de cima para baixo, página por página).`;

      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: {
          parts: [
            {
              inlineData: {
                data: base64Data,
                mimeType: 'application/pdf',
              },
            },
            {
              text: prompt,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pedidos: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    numero_pedido: { type: Type.STRING },
                    produto: { type: Type.STRING },
                    variacao: { type: Type.STRING },
                    quantidade: { type: Type.STRING },
                  },
                  required: ['numero_pedido', 'produto', 'quantidade'],
                },
              },
            },
            required: ['pedidos'],
          },
        },
      });

      const jsonStr = response.text?.trim();
      if (!jsonStr) {
        throw new Error('Nenhuma resposta JSON do Gemini');
      }
      const data = JSON.parse(jsonStr);

      if (!data.pedidos || data.pedidos.length === 0) {
        throw new Error('Nenhum pedido encontrado no PDF.');
      }

      const originalPdf = await PDFDocument.load(arrayBuffer);
      const newPdf = await PDFDocument.create();
      const fontRegular = await newPdf.embedFont(StandardFonts.Helvetica);
      const fontBold = await newPdf.embedFont(StandardFonts.HelveticaBold);

      const PAGE_WIDTH = 283.465; // 100mm
      const PAGE_HEIGHT = 425.197; // 150mm

      const pages = originalPdf.getPages();
      let orderIndex = 0;

      for (let i = 0; i < pages.length; i++) {
        const page = pages[i];
        const { width, height } = page.getSize();
        
        // Shopee labels are usually side-by-side on A4.
        // The label part is roughly the top 50% of the page.
        // We crop the bottom 51.2% to completely remove the checklist and scissors line,
        // while safely preserving the DANFE barcode which is near the cut line.
        const cropBottom = height * 0.512;

        const leftLabel = await newPdf.embedPage(page, {
          left: 0,
          bottom: cropBottom,
          right: width / 2,
          top: height,
        });

        const rightLabel = await newPdf.embedPage(page, {
          left: width / 2,
          bottom: cropBottom,
          right: width,
          top: height,
        });

        const labels = [leftLabel, rightLabel];

        for (const label of labels) {
          if (orderIndex >= data.pedidos.length) break;
          const pedido = data.pedidos[orderIndex];
          
          const newPage = newPdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
          
          const fontSize = 8; // Moderate font size
          const margin = 10;
          const textWidth = PAGE_WIDTH - (margin * 2);
          
          const paragraphs = [
            [
              { text: 'Produto: ', font: fontBold },
              { text: pedido.produto, font: fontRegular }
            ]
          ];
          
          if (pedido.variacao) {
            paragraphs.push([
              { text: 'Variação: ', font: fontBold },
              { text: pedido.variacao + '  ', font: fontRegular },
              { text: 'Quantidade: ', font: fontBold },
              { text: pedido.quantidade, font: fontRegular }
            ]);
          } else {
            paragraphs.push([
              { text: 'Quantidade: ', font: fontBold },
              { text: pedido.quantidade, font: fontRegular }
            ]);
          }
          
          const lines = wrapMixedText(paragraphs, textWidth, fontSize);
          
          const textLineHeight = fontSize + 4;
          const totalTextHeight = lines.length * textLineHeight;
          const separatorHeight = 10;
          
          // Calculate available space for the label
          const footerAreaHeight = totalTextHeight + margin + separatorHeight;
          const availableHeightForLabel = PAGE_HEIGHT - footerAreaHeight - margin;
          const availableWidthForLabel = PAGE_WIDTH - (margin * 2);
          
          const scale = Math.min(
            availableWidthForLabel / label.width,
            availableHeightForLabel / label.height
          );
          
          const scaledWidth = label.width * scale;
          const scaledHeight = label.height * scale;
          
          // Draw label at the top, centered horizontally
          newPage.drawPage(label, {
            x: (PAGE_WIDTH - scaledWidth) / 2,
            y: PAGE_HEIGHT - margin - scaledHeight,
            width: scaledWidth,
            height: scaledHeight,
          });

          // Draw separator line
          const lineY = PAGE_HEIGHT - margin - scaledHeight - (separatorHeight / 2);
          newPage.drawLine({
            start: { x: margin, y: lineY },
            end: { x: PAGE_WIDTH - margin, y: lineY },
            thickness: 1.5,
            color: rgb(0, 0, 0),
          });

          // Draw text at the bottom
          let textY = lineY - (separatorHeight / 2) - fontSize; // Start below the line
          for (const line of lines) {
            let currentX = margin;
            for (const segment of line) {
              newPage.drawText(segment.text, {
                x: currentX,
                y: textY,
                size: fontSize,
                font: segment.font,
                color: rgb(0, 0, 0),
              });
              currentX += segment.font.widthOfTextAtSize(segment.text, fontSize);
            }
            textY -= textLineHeight;
          }
          
          orderIndex++;
        }
      }

      const pdfBytes = await newPdf.save();
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
    } catch (err: any) {
      console.error('Error processing PDF:', err);
      setError(err.message || 'Ocorreu um erro inesperado.');
    } finally {
      setIsProcessing(false);
    }
  };

  const resetState = () => {
    setFile(null);
    setDownloadUrl(null);
    setError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <main className="min-h-screen bg-neutral-50 flex flex-col items-center justify-center p-4 font-sans">
      <div className="max-w-2xl w-full space-y-8">
        <div className="text-center space-y-2">
          <h1 className="text-4xl font-bold tracking-tight text-neutral-900">
            WePuff Etiquetas
          </h1>
          <p className="text-sm font-medium text-indigo-600">
            Desenvolvido por Daniel Joaquim Rodrigues
          </p>
          <p className="text-neutral-500">
            Otimizador de etiquetas de envio da Shopee para impressoras térmicas (100x150mm).
          </p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-neutral-200 p-8">
          <AnimatePresence mode="wait">
            {!file && !isProcessing && !downloadUrl && (
              <motion.div
                key="upload"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className={`relative border-2 border-dashed rounded-xl p-12 text-center transition-colors ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50'
                    : 'border-neutral-300 hover:border-neutral-400 bg-neutral-50/50'
                }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept="application/pdf"
                  className="hidden"
                />
                <div className="flex flex-col items-center justify-center space-y-4 cursor-pointer">
                  <div className="p-4 bg-white rounded-full shadow-sm border border-neutral-100">
                    <UploadCloud className="w-8 h-8 text-indigo-500" />
                  </div>
                  <div>
                    <p className="text-sm font-medium text-neutral-900">
                      Clique para fazer upload ou arraste o PDF
                    </p>
                    <p className="text-xs text-neutral-500 mt-1">
                      Apenas arquivos PDF da Shopee
                    </p>
                  </div>
                </div>
              </motion.div>
            )}

            {file && !isProcessing && !downloadUrl && (
              <motion.div
                key="preview"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="space-y-6"
              >
                <div className="flex items-center p-4 bg-neutral-50 rounded-xl border border-neutral-200">
                  <FileText className="w-8 h-8 text-indigo-500 mr-4" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-neutral-900 truncate">
                      {file.name}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {(file.size / 1024 / 1024).toFixed(2)} MB
                    </p>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      resetState();
                    }}
                    className="text-sm text-neutral-500 hover:text-neutral-700 px-3 py-1"
                  >
                    Trocar
                  </button>
                </div>

                <button
                  onClick={processFile}
                  className="w-full flex items-center justify-center py-3 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-medium transition-colors"
                >
                  Processar Etiquetas
                </button>
              </motion.div>
            )}

            {isProcessing && (
              <motion.div
                key="processing"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center py-12 space-y-4"
              >
                <Loader2 className="w-10 h-10 text-indigo-500 animate-spin" />
                <p className="text-sm font-medium text-neutral-600 text-center">
                  A IA está analisando e montando suas etiquetas...<br/>
                  Isso pode levar alguns segundos.
                </p>
              </motion.div>
            )}

            {downloadUrl && (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center justify-center py-8 space-y-6 text-center"
              >
                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-2">
                  <CheckCircle className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-xl font-semibold text-neutral-900">
                    Pronto para imprimir!
                  </h3>
                  <p className="text-sm text-neutral-500">
                    Suas etiquetas foram otimizadas para 100x150mm.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full pt-4">
                  <a
                    href={downloadUrl}
                    download="etiquetas_wepuff_100x150.pdf"
                    className="flex-1 flex items-center justify-center py-3 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-medium transition-colors"
                  >
                    <Download className="w-5 h-5 mr-2" />
                    Baixar PDF
                  </a>
                  <button
                    onClick={resetState}
                    className="flex-1 py-3 px-4 bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-xl font-medium transition-colors"
                  >
                    Processar Novo
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {error && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-6 p-4 bg-red-50 border border-red-100 rounded-xl flex items-start text-red-600"
            >
              <AlertCircle className="w-5 h-5 mr-3 flex-shrink-0 mt-0.5" />
              <p className="text-sm">{error}</p>
            </motion.div>
          )}
        </div>
      </div>
    </main>
  );
}
