from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.exceptions import AppError
from app.routers import auth, chat, llm, maintenance, snapshots, test_cases, test_runs, websites
from app.services import run_service


@asynccontextmanager
async def lifespan(app: FastAPI):
    # runs that were in progress when the server stopped can never finish
    run_service.cleanup_interrupted_runs()
    yield


app = FastAPI(title="Web Testing Assistant", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.FRONTEND_ORIGIN],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AppError)
async def app_error_handler(request: Request, exc: AppError):
    headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else None
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.message},
        headers=headers,
    )


@app.get("/health", tags=["meta"])
def health():
    return {"status": "ok"}


app.include_router(auth.router)
app.include_router(websites.router)
app.include_router(snapshots.router)
app.include_router(llm.router)
app.include_router(test_cases.router)
app.include_router(test_runs.router)
app.include_router(chat.router)
app.include_router(maintenance.router)