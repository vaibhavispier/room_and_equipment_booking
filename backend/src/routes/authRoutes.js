import { Router } from 'express';
import { createAuthController } from '../controllers/authController.js';
import { validateBody } from '../middleware/validate.js';
import {
  loginSchema,
  passwordResetSchema,
  signupSchema,
} from '../validations/authValidations.js';

export function createAuthRouter({ authenticate, authService } = {}) {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/signup', validateBody(signupSchema), controller.signup);
  router.post('/login', validateBody(loginSchema), controller.login);
  router.post('/password-reset', validateBody(passwordResetSchema), controller.passwordReset);
  router.post('/logout', authenticate, controller.logout);

  return router;
}
