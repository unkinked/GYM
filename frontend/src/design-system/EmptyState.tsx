import React from 'react';
import { Button } from './Button';

interface EmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}) => (
  <div className="flex flex-col items-center justify-center text-center py-10 px-6 rounded-[18px] bg-[#15181C] border border-dashed border-[#292E35]">
    <div className="h-12 w-12 rounded-[14px] bg-[#1D2126] border border-[#292E35] text-[#C2FF47] flex items-center justify-center mb-3.5">
      {icon}
    </div>
    <h3 className="text-[16px] font-bold text-[#F5F7FA]">{title}</h3>
    <p className="text-[13px] text-[#98A2B3] mt-1.5 max-w-[280px] leading-relaxed">
      {description}
    </p>
    {actionLabel && onAction && (
      <Button variant="primary" size="md" className="mt-4" onClick={onAction}>
        {actionLabel}
      </Button>
    )}
  </div>
);
