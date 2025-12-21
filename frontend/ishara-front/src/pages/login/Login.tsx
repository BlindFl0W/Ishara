import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { FormInput } from '../../components/FormInput';
import { AuthLayout } from '../../components/AuthLayout';

const loginSchema = z.object({
  email: z.email("Please enter a valid email address"),
  password: z
    .string()
    .min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginSchema>;

export function Login() {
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
      <form className="auth-form" onSubmit={handleSubmit(onSubmit)} noValidate>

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

        <Link to="/forgot-password" className="forgot-link">
          Forgot Password?
        </Link>

        <button type="submit" className="btn-submit">Log in</button>
      </form>

      <p className="auth-footer">
        Don't have an account? 
        <Link to="/register" className="link-primary">Sign Up</Link>
      </p>
    </AuthLayout>
  );
}