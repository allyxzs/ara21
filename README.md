<div align="center">
  <img src="public/assets/logo.png" alt="ARA 21" width="560" />
  <h1>Busca Facetada com Paginação por Cursor</h1>
  <p>Um catálogo de demonstração que une filtros úteis, consultas rápidas e navegação estável em conjuntos de dados grandes.</p>
  <p>
    <img src="https://img.shields.io/badge/Node.js-20%2B-416b37?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 20+" />
    <img src="https://img.shields.io/badge/PostgreSQL-16-4169e1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
    <img src="https://img.shields.io/badge/API-REST-91aa73?style=flat-square" alt="REST API" />
    <img src="https://img.shields.io/badge/tests-integration-71885d?style=flat-square" alt="Integration tests" />
  </p>
</div>

## Visão geral

O ARA 21 é uma base de busca reutilizável para catálogos de produtos, vagas, artigos e outros registros. O exemplo usa produtos para mostrar como combinar texto, faixa de preço, categorias e tags sem perder a previsibilidade da paginação.

<div align="center">
  <img src="public/assets/dashboard-preview.svg" alt="Prévia da interface de busca facetada do ARA 21" width="100%" />
  <sub>Prévia da interface de demonstração</sub>
</div>

## O que está incluído

- Busca textual com ranking por similaridade e suporte a busca parcial.
- Filtros combináveis por faixa de preço, categoria e tags.
- Facetas de categoria com contagens recalculadas para a busca atual.
- Ordenação por relevância, preço, data e nome com desempate determinístico.
- Paginação keyset baseada em cursor, sem `OFFSET` crescente.
- Cursor assinado com HMAC, associado aos filtros e à ordenação da consulta.
- Índices PostgreSQL B-tree, GIN e trigram para os caminhos de consulta.
- Interface adaptável para celular e desktop, API REST e dados de demonstração.
- Testes de integração para filtros, facetas, paginação e integridade do cursor.

## Executar localmente

Com Docker instalado, suba a API e o PostgreSQL já preenchido com dados de exemplo:

```bash
docker compose up --build
```

A interface fica disponível em `http://localhost:3000` e a API em `http://localhost:3000/api/v1/products`. Para encerrar, use `docker compose down`.

Testes unitários da busca (validação, clamp de limite, cursor HMAC adulterado/de outra busca e SQL parametrizado), sem banco:

```bash
npm test
```

Para executar a suíte de integração, defina `DATABASE_URL` para um PostgreSQL inicializado com os arquivos de `db/` e rode:

```bash
npm install
npm run test:integration
```

## Como funciona

```mermaid
flowchart LR
  A[Busca e filtros] --> B[Normalização e validação]
  B --> C[Consulta PostgreSQL indexada]
  C --> D[Resultados e facetas]
  D --> E[Cursor assinado]
  E -->|próxima página| C
```

A consulta usa a última chave ordenada e um identificador único como desempate. Assim, cada nova página começa depois do último registro visto, mesmo quando o conjunto de resultados é grande. O cursor leva uma assinatura e uma impressão dos filtros para impedir alterações ou reutilização em outra busca.

## API

`GET /api/v1/products`

| Parâmetro | Exemplo | Uso |
|---|---|---|
| `q` | `fone` | Busca no nome e na descrição |
| `minPrice` / `maxPrice` | `100` / `500` | Intervalo em reais |
| `category` | `Áudio` | Uma ou mais categorias |
| `tags` | `bluetooth` | Tags; todas as fornecidas devem corresponder |
| `sort` | `price_asc` | `relevance`, `price_asc`, `price_desc`, `newest`, `name` |
| `limit` | `12` | Tamanho da página, até 50 |
| `cursor` | token retornado | Continua a busca na próxima página |

A resposta contém `items`, `facets.categories` e `page`, com total, indicador de próxima página e cursor seguinte. O endpoint `/api/health` informa a disponibilidade da API e do banco.

## Estrutura

```text
src/                 API, conexão e mecanismo de busca
public/              interface web, estilos e assets
db/                  esquema, índices e catálogo de exemplo
tests/               testes de integração PostgreSQL
Dockerfile           imagem da API
docker-compose.yml   API e banco para desenvolvimento
```

## Tecnologias

**Node.js · Express · PostgreSQL · SQL · HTML · CSS · JavaScript · Docker**

## Qualidade de consulta

- `pg_trgm` e índice GIN para busca textual por similaridade.
- Índices B-tree compostos alinhados às ordenações mais usadas.
- Índice GIN para tags e índice de categoria para as facetas.
- Limite de página, validação das faixas e do cursor antes da consulta.
- Ordenação sempre determinística para evitar resultados repetidos entre páginas.

## Licença

MIT — consulte [LICENSE](LICENSE).
