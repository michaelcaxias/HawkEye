# HawkEye

Um sistema de monitoramento de alterações pontuais em websites, rodando Node.js, Puppeteer, Redis (BullMQ), e Docker.

## Arquitetura
Consiste em dois serviços principais e um servidor Redis:
- **Bot Service**: Escuta comandos no Discord (ex: `/monitor`) e agenda as tarefas.
- **Worker Service**: Processa a fila, abre a página Web via Puppeteer Stealth, avalia alterações baseadas em Hash MD5 do conteúdo selecionado (CSS), e avisa via webhook no Discord enviando as screenshots.
- **Redis**: Fila (BullMQ) + Cache do último Hash MD5 para evitar notificações duplicadas.

## Requisitos
- Docker & Docker Compose
- Node.js (se for rodar localmente sem Docker)
- Token de Bot do Discord (com permissões para comandos Slash)

## Variáveis de Ambiente (.env)
Crie um arquivo `.env` na raiz do projeto contendo as seguintes variáveis:
```env
# Discord Token (para o bot registrar os slash commands e ler interações)
DISCORD_TOKEN=seu-token-aqui
```

## Como Usar
Para iniciar o sistema via Docker Compose:
```bash
docker-compose up -d --build
```
Isso vai subir as 3 instâncias: `redis`, `bot` e `worker`.

## Parâmetros da Fila
O Bot envia trabalhos contendo:
- `url`: A URL a ser monitorada.
- `selector`: Seletor CSS para extrair o conteúdo a ser validado via Hash.
- `webhookUrl`: URL do Discord Webhook para receber as capturas de tela quando houver atualização.
