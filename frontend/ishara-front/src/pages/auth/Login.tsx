import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import FormInput from '../../components/FormInput.tsx';
import AuthLayout from './AuthLayout.tsx';
import styles from './Auth.module.css';


const loginSchema = z.object({
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export default function Login() {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = (data: LoginFormData) => {
    console.log("Login Data:", data);
    // Simulate API call
    navigate('/home');
  };

  return (
    <AuthLayout title="Login">
      <form
        className={styles['auth-form']}
        onSubmit={handleSubmit(onSubmit)} noValidate
      >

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
          placeholder="Enter Your Password"
          error={errors.password?.message}
          registration={register("password")}
        />

        <Link to="/forgot-password" className={styles['forgot-link']}>
          Forgot Password?
        </Link>

        <button type="submit" className={styles['btn-submit']}>Log in</button>
      </form>

      <p className={styles['auth-footer']}>
        Don't have an account? 
        <Link to="/register" className={styles['link-primary']}>Sign Up</Link>
      </p>
    </AuthLayout>
  );
}