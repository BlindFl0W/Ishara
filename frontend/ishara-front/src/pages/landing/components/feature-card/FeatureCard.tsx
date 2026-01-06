import React from 'react';
import styles from './FeatureCard.module.css';

interface FeatureCardProps {
  title: string;
  description: string;
  icon: React.ReactNode;
}

const FeatureCard = ({ title, description, icon }: FeatureCardProps) => {
  return (
    <article className={styles['feature-box']}>
      {icon}
      <h3>{title}</h3>
      <p className="text-secondary">{description}</p>
    </article>
  );
}

export default FeatureCard;