from dotenv import load_dotenv
from fastapi import FastAPI

load_dotenv()

from src.api.routes import router

app = FastAPI(
    title="NIA Caraga Document Filing Automation",
    version="0.1.0",
)
app.include_router(router)
