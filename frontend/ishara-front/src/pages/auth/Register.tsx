import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from './AuthLayout.tsx';
import FormInput from '../../components/FormInput.tsx';
import styles from './Auth.module.css';

const LANGUAGES = [
  { value: 'English', label: 'English' },
  { value: 'Arabic', label: 'Arabic' },
  { value: 'German', label: 'German' },
];

const SIGN_LANGUAGES = [
  { value: 'asl', label: 'ASL (American Sign Language)' },
  { value: 'arsl', label: 'ARSL (Arabic Sign Language)' },
  { value: 'gsl', label: 'GSL (German Sign Language)' },
];

const FONT_SIZES = [
  { value: 'small', label: 'Small' },
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
];

const registerSchema = z.object({
  fullName: z.string().min(4, "Name must be more than 4 characters"),
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).+$/,
      "Password must include uppercase, lowercase, number, and special character"
    ),
  language: z.string(),
  signLanguage: z.string(),
  fontSize: z.string(),
});

type RegisterFormData = z.infer<typeof registerSchema>;

export default function Register() {
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      language: "English",
      signLanguage: "asl",
      fontSize: "small"
    }
  });

  const onSubmit = (data: RegisterFormData) => {
    console.log("Register Data:", data);
    navigate('/home');
  };

  return (
    <AuthLayout title="Create Account">
      <form
        className={styles['auth-form']}
        onSubmit={handleSubmit(onSubmit)} noValidate
      >
        <FormInput
          id="fullName"
          label="Full Name"
          type="text"
          placeholder="Enter Your Full Name"
          error={errors.fullName?.message}
          registration={register("fullName")}
        />

        <FormInput
          id="email"
          label="E-mail"
          type="email"
          placeholder="Enter Your E-mail"
          error={errors.email?.message}
          registration={register("email")}
        />

        <FormInput
          id="password"
          label="Password"
          type="password"
          placeholder="Create a Password"
          error={errors.password?.message}
          registration={register("password")}
        />

        <FormInput
          id="language"
          label="Preferred Language"
          type="select"
          options={LANGUAGES}
          error={errors.language?.message}
          registration={register("language")}
        />

        <FormInput
          id="signLanguage"
          label="Sign Language"
          type="select"
          options={SIGN_LANGUAGES}
          error={errors.signLanguage?.message}
          registration={register("signLanguage")}
        />

        <FormInput
          id="fontSize"
          label="Font Size"
          type="select"
          options={FONT_SIZES}
          error={errors.fontSize?.message}
          registration={register("fontSize")}
        />

        <button type="submit" className={styles['btn-submit']}>Sign Up</button>
      </form>

      <p className={styles['auth-footer']}>
        Already have an account? 
        <Link to="/login" className={styles['link-primary']}>Log In</Link>
      </p>
    </AuthLayout>
  );
}