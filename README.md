# Escuta Autoral

Rede social para músicos independentes, baseada na estrutura da Galeria Nudista.

- Cadastro e login com e-mail e senha (sem aviso de 18+ e sem data de nascimento)
- Perfil com foto, nome artístico e descrição
- **Meus Álbuns:** crie álbuns e adicione músicas (MP3, WAV, OGG, M4A, AAC, FLAC ou Opus, até 50 MB por faixa)
- **Player do álbum:** toca todas as faixas em sequência, com anterior/próxima, barra de progresso, aleatório e repetir; curtida com coração em cada música, mostrando quem curtiu
- **Álbuns públicos:** no **Descobrir**, no perfil, nas comunidades e no feed, qualquer pessoa logada ouve o álbum inteiro e pode **curtir o álbum** (com contagem, nomes de quem curtiu e notificação para o dono), além da curtida de cada música
- Links de compartilhamento do álbum, com senha e prazo opcionais, para quem não tem conta ouvir
- **Feed:** posts, álbuns novos, gente chegando, notícia da semana e agenda de eventos
- **Comunidades:** nome e tema livres; qualquer membro cria álbuns dentro dela, com as mesmas regras de acesso
- **Amigos e Conversas:** chat só entre amigos; bloqueio desfaz amizade, fecha chat e revoga acessos aos álbuns
- **Notificações** na foto de perfil (curtidas, pedidos, amizades, mensagens) e guia de primeiros passos no Feed
- **Moderação transparente:** qualquer usuário denuncia álbum ou música (inclusive por direitos autorais); o administrador só revisa o conteúdo denunciado, com registro em log — álbum não denunciado continua fechado também para o admin
- **Perfis demo (só o administrador):** criar só com nome, entrar/excluir, bolinha de notificações por perfil; para os outros usuários é um perfil normal, sem selo
- Páginas públicas: como funciona, notícias da música independente, eventos, casas de show e o que é música independente — notícias, eventos e casas atualizados automaticamente toda semana

Por dentro, as tabelas `galleries`/`photos` guardam os álbuns e as faixas (a coluna
`caption` é o nome da música e `media_type='audio'`). Os nomes internos foram
mantidos de propósito para preservar RLS, comunidades, amizade, chat,
moderação e perfis demo exatamente como já funcionavam na Galeria Nudista.
O bucket de arquivos das faixas (e das fotos do feed) é `album-tracks`.

## Como funciona (pilha)

| Parte | Tecnologia |
|---|---|
| Frontend | Vite + React + TypeScript (SPA, sem servidor próprio) |
| Autenticação, banco e arquivos | Supabase (Auth, Postgres + RLS, Storage) |
| Hospedagem do frontend | Vercel (plano gratuito) |

## Publicar (uma vez só)

É um site novo e separado da Galeria Nudista: precisa de um projeto Supabase
novo, um repositório GitHub novo e um projeto Vercel novo. Não reutilize o
Supabase da Galeria Nudista (misturaria usuários e dados dos dois sites).

### 1. Supabase novo

1. Em https://supabase.com/dashboard, **New project**, nome `escuta-autoral`, região South America (São Paulo) se disponível. Guarde a senha do banco.
2. **SQL Editor → New query:** cole todo o `supabase/schema.sql` e clique **Run**.
3. **Authentication → Providers → Email:** desative **Confirm email** para o login funcionar de imediato.
4. **Edge Functions → Deploy a new function → Via Editor:** nome `admin-demo-profiles`, cole todo o `supabase/functions/admin-demo-profiles/index.ts` e **Deploy**.
5. **Project Settings → API:** copie a **Project URL** e a chave **anon/public legada (JWT, começa com `eyJ`)** — a chave nova `sb_publishable_...` não funcionou na Galeria Nudista. Nunca use a `service_role` no site.

### 2. GitHub + Vercel

1. Suba esta pasta para um repositório novo no GitHub (ex.: `escuta-autoral`).
2. Na Vercel, **Add New → Project**, importe o repositório (Framework Preset: Vite).
3. Em **Environment Variables**, adicione como tipo **Config** (não Secret):
   - `VITE_SUPABASE_URL` = Project URL do Supabase novo
   - `VITE_SUPABASE_ANON_KEY` = anon legada (JWT)
4. **Deploy.** O endereço esperado é `https://escuta-autoral.vercel.app` (se estiver ocupado, a Vercel sugere outro — aí é preciso trocar o endereço nas páginas públicas, no `index.html`, no `sitemap.xml` e no `robots.txt`).
5. O primeiro usuário real cadastrado vira administrador automaticamente — cadastre-se primeiro, antes de divulgar.

### 3. Perfis demo (opcional, recomendado no começo)

Com a `service_role` do projeto novo, só localmente:

```bash
SUPABASE_URL=https://SEU-PROJETO.supabase.co \
SUPABASE_SERVICE_ROLE_KEY=sua-service-role-key \
npm run seed:demo
```

Cria 4 músicos de demonstração (Marina Souza, Rafael Lima, Camila Duarte e
Débora) com álbuns de faixas de exemplo do SoundHelix e a comunidade
“MPB Autoral RJ”, todos públicos. Pedidos de amizade para demos são aceitos
automaticamente em ~3 minutos, para dar para testar o chat. Para remover:
`npm run seed:demo:remove` ou `supabase/remove-demo.sql`.

## Notícias e eventos toda semana

A tarefa automática semanal (sexta, por volta das 10h, horário de Brasília)
pesquisa notícias da música independente e eventos/casas de show, atualiza
`public/noticias.html`, `public/eventos.html`, `public/casas-de-show.html`,
o `sitemap.xml` e acrescenta os anúncios no início de
`public/feed-anuncios.json` (para aparecerem no Feed), publica no GitHub e
relata o link. Cada anúncio precisa de um `id` único para poder ser curtido.

## Rodar localmente

```bash
cp .env.example .env   # preencha com a URL e a anon key do Supabase novo
npm install
npm run dev
npm run build          # versão de produção
```
