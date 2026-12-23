'use client';

import React from 'react';

interface MdTextFieldProps {
  label: string;
  value: string;
  onValueChange: (val: string) => void;
  type?: 'text' | 'password' | 'search' | 'email';
  placeholder?: string;
  maxLength?: number;
  supportingText?: string;
  disabled?: boolean;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  leadingIcon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
}

/**
 * Crisp, undistorted Material 3 styled text field.
 * Always renders perfectly on both desktop & mobile without web-component hydration flicker.
 */
export function MdTextField({
  label,
  value,
  onValueChange,
  type = 'text',
  placeholder,
  maxLength,
  supportingText,
  disabled,
  onKeyDown,
  leadingIcon,
  trailingIcon,
  className,
  style,
  autoFocus,
}: MdTextFieldProps) {
  return (
    <div className={`field-group ${className || ''}`} style={style}>
      {label && <label className="field-label">{label}</label>}
      <div className="field-wrap">
        {leadingIcon && <span className="field-icon-left">{leadingIcon}</span>}
        <input
          className={`field-input ${leadingIcon ? 'has-left' : ''} ${trailingIcon ? 'has-right' : ''}`}
          type={type}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          placeholder={placeholder}
          maxLength={maxLength}
          disabled={disabled}
          onKeyDown={onKeyDown}
          autoFocus={autoFocus}
        />
        {trailingIcon && <span className="field-icon-right">{trailingIcon}</span>}
      </div>
      {supportingText && (
        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>{supportingText}</span>
      )}
    </div>
  );
}

interface MdSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
  disabled?: boolean;
}

export function MdSwitch({ checked, onChange, ariaLabel, disabled }: MdSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => !disabled && onChange(!checked)}
      style={{ opacity: disabled ? 0.5 : 1, cursor: disabled ? 'not-allowed' : 'pointer' }}
    >
      <span className="switch-thumb" />
    </button>
  );
}
