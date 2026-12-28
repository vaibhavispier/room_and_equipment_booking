import { AppError } from '../utils/AppError.js';

function formatIssues(error) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
}

export function validateBody(schema) {
  return function validateBodyMiddleware(req, _res, next) {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Invalid request body.', formatIssues(parsed.error))
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function validateParams(schema) {
  return function validateParamsMiddleware(req, _res, next) {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Invalid route parameters.', formatIssues(parsed.error))
      );
      return;
    }
    req.params = parsed.data;
    next();
  };
}

export function validateQuery(schema) {
  return function validateQueryMiddleware(req, _res, next) {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(
        new AppError(400, 'VALIDATION_ERROR', 'Invalid query parameters.', formatIssues(parsed.error))
      );
      return;
    }
    req.query = parsed.data;
    next();
  };
}
