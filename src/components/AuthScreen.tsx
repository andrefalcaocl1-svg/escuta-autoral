import { useState } from 'react'
import { supabase } from '../lib/supabase'

export default function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [accountType, setAccountType] = useState<'artist' | 'contractor' | 'producer'>('artist')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setInfo('')
    setLoading(true)
    try {
      if (!supabase) throw new Error('Supabase não configurado.')
      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin,
        })
        if (error) throw error
        setInfo('Se esse e-mail tiver conta, enviamos um link para criar uma senha nova. Confira sua caixa de entrada (e o spam).')
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { display_name: name.trim() || email.split('@')[0], account_type: accountType } },
        })
        if (error) throw error
        if (data.user) {
          try {
            await supabase.from('profiles').upsert(
              { id: data.user.id, email, display_name: name.trim() || email.split('@')[0], account_type: accountType },
              { onConflict: 'id', ignoreDuplicates: true },
            )
          } catch {
            // Ignora: o trigger handle_new_user cria o perfil.
          }
        }
        setInfo('Conta criada! Se a confirmação de e-mail estiver ativa no Supabase, confirme o e-mail antes de entrar. Caso contrário, você já pode entrar.')
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="container" style={{ maxWidth: 520 }}>
      <h1>🎧 Escuta <span style={{ color: 'var(--accent)' }}>Autoral</span></h1>
      <p className="muted">
        Onde músicos independentes encontram quem contrata — e onde bandas, casas e
        produtores/empresários trabalham juntos.
      </p>
      <p className="muted">
        Monte seu álbum com player e seja ouvido de verdade. Candidate-se às chamadas de show,
        receba convites das casas e feche datas com agenda e avaliações. Tem banda ou projeto?
        Crie uma conta compartilhada para postar, lançar álbuns e conversar em grupo.
        É produtor/empresário? Entre para os projetos e ajude a cuidar da carreira e da programação.
      </p>
      <p className="muted">
        Grátis, direto do celular: instale como aplicativo e receba notificações quando chamarem você.
      </p>
      <div className="card">
        <h2>{mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Esqueci minha senha'}</h2>
        {error && <div className="error">{error}</div>}
        {info && <div className="notice">{info}</div>}
        <form onSubmit={submit}>
          {mode === 'signup' && (
            <>
              <label>Que tipo de conta você quer?</label>
              <div className="row">
                <button type="button" className={accountType === 'artist' ? '' : 'secondary'} onClick={() => setAccountType('artist')}>
                  🎤 Artista / músico
                </button>
                <button type="button" className={accountType === 'contractor' ? '' : 'secondary'} onClick={() => setAccountType('contractor')}>
                  🎧 Contratante / casa de show
                </button>
                <button type="button" className={accountType === 'producer' ? '' : 'secondary'} onClick={() => setAccountType('producer')}>
                  🎛️ Produtor/empresário
                </button>
              </div>
              <p className="muted">
                {accountType === 'artist'
                  ? 'Para divulgar seus álbuns, vídeos e fotos e ser encontrado por quem contrata. Quer inscrever uma banda? Primeiro crie seu perfil individual aqui; depois, lá dentro do aplicativo, na aba 🎸 Projetos, você cria o perfil da banda e convida os outros integrantes.'
                  : accountType === 'producer'
                    ? 'Produtor/empresário artístico ou de evento: participe de projetos de banda e de equipes de casa de show, postando e administrando junto com eles.'
                    : 'Para casas de show, bares e eventos: perfil do espaço, ficha e contato para os músicos falarem com você.'}
              </p>
              <label>{accountType === 'contractor' ? 'Nome da casa ou evento' : 'Seu nome ou nome artístico'}</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required placeholder={accountType === 'contractor' ? 'Ex.: Audio Rebel' : 'Ex.: Ana Silva'} />
            </>
          )}
          <label>E-mail</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="voce@email.com" />
          {mode !== 'forgot' && (
            <>
              <label>Senha</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} placeholder="Mínimo 6 caracteres" />
            </>
          )}
          {mode === 'forgot' && (
            <p className="muted">Digite o e-mail da sua conta que a gente manda um link para criar uma senha nova.</p>
          )}
          <button type="submit" disabled={loading} style={{ width: '100%' }}>
            {loading ? 'Aguarde...' : mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar minha conta' : 'Enviar link de recuperação'}
          </button>
        </form>
        <p style={{ textAlign: 'center' }}>
          <button className="secondary" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
            {mode === 'login' ? 'Ainda não tenho conta — criar conta' : 'Já tenho conta — entrar'}
          </button>
        </p>
        {mode === 'login' && (
          <p style={{ textAlign: 'center' }}>
            <button className="secondary" onClick={() => setMode('forgot')}>
              Esqueci minha senha
            </button>
          </p>
        )}
      </div>
      <p className="muted" style={{ textAlign: 'center', fontSize: 14 }}>
        <a href="/como-funciona.html">Como funciona</a>
        {' · '}
        <a href="/noticias.html">Notícias</a>
        {' · '}
        <a href="/eventos.html">Eventos</a>
        {' · '}
        <a href="/casas-de-show.html">Casas de show</a>
        {' · '}
        <a href="/musica-independente.html">Música independente</a>
      </p>
    </div>
  )
}
