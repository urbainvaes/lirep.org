# One command before a deploy: every type-check and every test.
#   make check
# (The backend's tests want its virtualenv, backend/.venv: see the README.)

.PHONY: check check-backend check-frontend check-mobile

check: check-backend check-frontend check-mobile
	@echo "All checks passed."

check-backend:
	cd backend && .venv/bin/python -m unittest discover -s tests

check-frontend:
	cd frontend && npm run --silent check && npm test --silent

check-mobile:
	cd mobile && npm run --silent check && npm test --silent
