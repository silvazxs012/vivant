# Recursos multimodais

A VIVANT oferece endpoints locais autenticados para geração de imagens e análise de imagens/vídeos.

## Provedores e configuração

- Geração de imagens: OpenAI Images API, usando `OPENAI_API_KEY` e `OPENAI_IMAGE_MODEL` (padrão `gpt-image-2.5-flare`).
- Análise de imagens e vídeos: Gemini API, usando `GEMINI_API_KEY` e `GEMINI_MEDIA_MODEL` (padrão `gemini-3.8-flash`).

Essas chaves são credenciais de API separadas. A assinatura ChatGPT/SIWC não substitui `OPENAI_API_KEY` e não paga chamadas da Images API. O uso da Gemini API pode gerar cobrança ou consumir cota da conta Google.

## Endpoints

- `POST /api/media/images/generate`: JSON `{"prompt":"..."}`; retorna imagem PNG em base64.
- `POST /api/media/analyze/image`: multipart com `file` e `prompt`.
- `POST /api/media/analyze/video`: multipart com `file` e `prompt`.

Todos exigem `Authorization: Bearer VIVANT_API_KEY`. Arquivos não são persistidos pela VIVANT. Imagens aceitas: JPEG, PNG e WebP até 10 MB. Vídeos aceitos: MP4, MPEG, MOV e WebM até 18 MB. A VIVANT envia vídeos pela Gemini Files API, aguarda o estado ACTIVE, analisa o URI e tenta excluir o arquivo remoto ao terminar. Imagens continuam usando dados inline.

## Privacidade e limites

O arquivo e o prompt são enviados ao provedor externo escolhido. Não envie mídia privada sem compreender as políticas de retenção e processamento do provedor. Respostas multimodais podem conter erros e devem ser verificadas. Não há processamento em segundo plano nem armazenamento automático de mídia.
