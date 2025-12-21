import React from 'react';
import './feature-card.css';

interface FeatureCardProps {
  title: string;
  description: string;
  icon: React.ReactNode;
}

export function FeatureCard({ title, description, icon }: FeatureCardProps) {
  return (
    <article className="feature-box">
      {icon}
      <h3>{title}</h3>
      <p className="text-secondary">{description}</p>
    </article>
  );
}