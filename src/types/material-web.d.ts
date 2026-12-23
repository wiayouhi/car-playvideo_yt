import React from 'react';

type MaterialElementProps = React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
  [key: string]: unknown;
};

declare global {
  namespace JSX {
    interface IntrinsicElements {
      'md-filled-button': MaterialElementProps;
      'md-outlined-button': MaterialElementProps;
      'md-text-button': MaterialElementProps;
      'md-filled-tonal-button': MaterialElementProps;
      'md-elevated-button': MaterialElementProps;
      'md-icon-button': MaterialElementProps;
      'md-filled-icon-button': MaterialElementProps;
      'md-filled-tonal-icon-button': MaterialElementProps;
      'md-outlined-icon-button': MaterialElementProps;
      'md-fab': MaterialElementProps;
      'md-outlined-text-field': MaterialElementProps;
      'md-filled-text-field': MaterialElementProps;
      'md-chip-set': MaterialElementProps;
      'md-assist-chip': MaterialElementProps;
      'md-filter-chip': MaterialElementProps;
      'md-suggestion-chip': MaterialElementProps;
      'md-input-chip': MaterialElementProps;
      'md-switch': MaterialElementProps;
      'md-checkbox': MaterialElementProps;
      'md-tabs': MaterialElementProps;
      'md-primary-tab': MaterialElementProps;
      'md-secondary-tab': MaterialElementProps;
      'md-linear-progress': MaterialElementProps;
      'md-circular-progress': MaterialElementProps;
      'md-divider': MaterialElementProps;
      'md-ripple': MaterialElementProps;
      'md-elevation': MaterialElementProps;
    }
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'md-filled-button': MaterialElementProps;
      'md-outlined-button': MaterialElementProps;
      'md-text-button': MaterialElementProps;
      'md-filled-tonal-button': MaterialElementProps;
      'md-elevated-button': MaterialElementProps;
      'md-icon-button': MaterialElementProps;
      'md-filled-icon-button': MaterialElementProps;
      'md-filled-tonal-icon-button': MaterialElementProps;
      'md-outlined-icon-button': MaterialElementProps;
      'md-fab': MaterialElementProps;
      'md-outlined-text-field': MaterialElementProps;
      'md-filled-text-field': MaterialElementProps;
      'md-chip-set': MaterialElementProps;
      'md-assist-chip': MaterialElementProps;
      'md-filter-chip': MaterialElementProps;
      'md-suggestion-chip': MaterialElementProps;
      'md-input-chip': MaterialElementProps;
      'md-switch': MaterialElementProps;
      'md-checkbox': MaterialElementProps;
      'md-tabs': MaterialElementProps;
      'md-primary-tab': MaterialElementProps;
      'md-secondary-tab': MaterialElementProps;
      'md-linear-progress': MaterialElementProps;
      'md-circular-progress': MaterialElementProps;
      'md-divider': MaterialElementProps;
      'md-ripple': MaterialElementProps;
      'md-elevation': MaterialElementProps;
    }
  }
}

export {};
