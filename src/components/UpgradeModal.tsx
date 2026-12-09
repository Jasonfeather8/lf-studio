import { LockKeyhole, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Modal from '@/components/Modal';
import Button from '@/components/ui/Button';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  limit: number;
  planName: string;
}

export default function UpgradeModal({ isOpen, onClose, limit, planName }: UpgradeModalProps) {
  const navigate = useNavigate();

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Limite do plano atingido">
      <div className="space-y-5 pt-1">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300">
          <div className="relative">
            <LockKeyhole size={25} />
            <Sparkles className="absolute -right-3 -top-2" size={14} />
          </div>
        </div>
        <p className="text-center text-sm font-semibold leading-relaxed text-slate-600 dark:text-neutral-300">
          O plano {planName} permite até {limit} pacientes. Faça upgrade para continuar cadastrando.
        </p>
        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row">
          <Button variant="secondary" onClick={onClose}>
            Fechar
          </Button>
          <Button onClick={() => navigate('/plan')}>Ver planos</Button>
        </div>
      </div>
    </Modal>
  );
}
