import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import { motion } from 'motion/react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import logo from '../assets/logo.png';
import {
  clearPasswordRecovery,
  getPendingRecoveryCode,
  isPasswordRecoveryPending,
} from '@/utils/passwordRecovery';

export default function ResetPassword() {
  const { session, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const code = getPendingRecoveryCode();
  const exchangeStarted = useRef(false);
  const [exchangedSession, setExchangedSession] = useState(false);
  const [exchangeFailed, setExchangeFailed] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!code || session || authLoading || exchangeStarted.current) return;

    exchangeStarted.current = true;
    void supabase.auth.exchangeCodeForSession(code).then(({ data, error: exchangeError }) => {
      if (exchangeError || !data.session) {
        setExchangeFailed(true);
        return;
      }
      setExchangedSession(true);
    });
  }, [authLoading, code, session]);

  const hasRecoverySession = isPasswordRecoveryPending() && (Boolean(session) || exchangedSession);
  const isUnavailable = !authLoading && !hasRecoverySession && (!code || exchangeFailed);

  // Link inválido ou expirado: libera o estado de recuperação. Sem isso o porteiro
  // devolveria o usuário para esta tela e ele ficaria preso, sem conseguir voltar
  // para o login.
  useEffect(() => {
    if (isUnavailable) clearPasswordRecovery();
  }, [isUnavailable]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!password) {
      setError('Informe uma nova senha.');
      return;
    }

    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }

    setIsSubmitting(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });

    if (updateError) {
      setError('Não foi possível atualizar sua senha. Tente novamente.');
      setIsSubmitting(false);
      return;
    }

    clearPasswordRecovery();
    await supabase.auth.signOut();
    navigate('/login', { replace: true, state: { passwordUpdated: true } });
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-neutral-950 flex items-center justify-center p-4 bg-dots transition-colors duration-300">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-white dark:bg-neutral-900 p-8 rounded-[32px] shadow-2xl border border-slate-100 dark:border-neutral-800"
      >
        <div className="text-center mb-10 flex flex-col items-center">
          <div className="w-36 h-36 mb-2 drop-shadow-lg">
            <img src={logo} alt="LF Studio" className="w-full h-full object-contain" />
          </div>
          <p className="text-slate-400 dark:text-neutral-500 font-black text-[10px] uppercase tracking-[0.2em] mt-2">
            Redefinir Senha
          </p>
        </div>

        {authLoading || (code && !hasRecoverySession && !exchangeFailed) ? (
          <div className="flex justify-center py-8" role="status" aria-label="Verificando link">
            <Loader2 size={24} className="animate-spin text-[#0D9488]" />
          </div>
        ) : isUnavailable ? (
          <div className="space-y-6 text-center">
            <p className="text-sm text-slate-600 dark:text-neutral-300 font-bold">
              Este link de redefinição é inválido ou expirou. Solicite um novo link para definir sua senha.
            </p>
            <Link
              to="/login"
              className="w-full bg-[#0D9488] hover:bg-[#0f766e] text-white font-black py-4 rounded-2xl transition-all duration-200 flex items-center justify-center gap-2 shadow-xl shadow-[#0D9488]/20 uppercase tracking-widest text-xs"
            >
              <LogIn size={16} />
              Voltar para o login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-[10px] font-black text-slate-400 dark:text-neutral-500 uppercase tracking-widest mb-1.5 ml-1">Nova Senha</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  className="w-full px-5 py-3.5 bg-slate-50 dark:bg-neutral-850 border border-transparent dark:border-neutral-800 rounded-2xl focus:border-[#0D9488] focus:ring-1 focus:ring-[#0D9488]/20 transition-all outline-none text-slate-900 dark:text-white font-bold text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors p-1 cursor-pointer"
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-400 dark:text-neutral-500 uppercase tracking-widest mb-1.5 ml-1">Confirmar Nova Senha</label>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="••••••••"
                className="w-full px-5 py-3.5 bg-slate-50 dark:bg-neutral-850 border border-transparent dark:border-neutral-800 rounded-2xl focus:border-[#0D9488] focus:ring-1 focus:ring-[#0D9488]/20 transition-all outline-none text-slate-900 dark:text-white font-bold text-sm"
              />
            </div>

            {error && (
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="text-xs text-red-500 dark:text-red-400 font-bold bg-red-50 dark:bg-red-950/20 p-3 rounded-xl border border-red-100 dark:border-red-900/30"
              >
                {error}
              </motion.p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#0D9488] hover:bg-[#0f766e] text-white font-black py-4 rounded-2xl transition-all duration-200 active:scale-[0.98] disabled:opacity-70 disabled:cursor-not-allowed flex items-center justify-center gap-2 mt-4 shadow-xl shadow-[#0D9488]/20 uppercase tracking-widest text-xs cursor-pointer"
            >
              {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <LogIn size={16} />}
              <span>{isSubmitting ? 'Atualizando senha...' : 'Atualizar senha'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                clearPasswordRecovery();
                navigate('/login', { replace: true });
              }}
              className="w-full text-center text-xs font-bold text-slate-400 dark:text-neutral-500 hover:text-slate-600 dark:hover:text-neutral-300 transition-colors pt-2 cursor-pointer"
            >
              Voltar para o login
            </button>
          </form>
        )}

        <div className="mt-8 text-center">
          <p className="text-[10px] text-slate-400 dark:text-neutral-500 font-bold uppercase tracking-widest">
            &copy; {new Date().getFullYear()} LF Studio • Clinical Management
          </p>
        </div>
      </motion.div>
    </div>
  );
}
