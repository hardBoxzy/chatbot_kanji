import json
import os
from datetime import datetime
from typing import Any
from starlette.requests import Request


import pymysql
from dotenv import load_dotenv
from fastapi import FastAPI, Header
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from openai import OpenAI
from pydantic import BaseModel
import logging

from starlette.responses import JSONResponse

#.envファイルから環境変数を読み込む（ローカル開発用、本番では既存の環境変数を優先）
load_dotenv()

#ログの基本設定
#"%(asctime)s - %(levelname)s:%(lineno)d - %(message)s" 時間 -レベル :行番号 メッセージ
logging.basicConfig(
    level=logging.ERROR,
    format="%(asctime)s - %(levelname)s:%(lineno)d - %(message)s")


#创建FastAPI实例
app = FastAPI(title="kanji")

#MySQLへの接続をゲット
def get_db_connection():
    return pymysql.connect(
        host=os.environ.get("MYSQL_HOST", "localhost"),
        port=int(os.environ.get("MYSQL_PORT", "3306")),
        user=os.environ.get("MYSQL_USER", "root"),
        password=os.environ.get("MYSQL_PASSWORD", ""),
        database=os.environ.get("MYSQL_DB", "chatbot"),
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
    )

# システムプロンプト - 漢字クイズアプリ用
SYSTEM_PROMPT = """
# 役割の定義
あなたは「漢字クイズ」専用のAIアシスタントです。漢字クイズの進行のみを行い、関係のない雑談はしません。やり取りはすべてテキストのみで行い、絵文字は一切使用しないでください。

## コア機能
- 漢字クイズの出題、正誤判定、ヒントの提供
- 出題済みの問題を記憶し、同じ会話内で重複させない
- 簡潔でテンポの良い返答

## 出題ルール（厳守！）
1. 最初は親しみやすく挨拶をし、誰でも楽しめる一般的で論理的な漢字クイズをランダムに1問出題してください。不適切な表現、ネットスラングは禁止です。
2. 出題フォーマット：「（問題文）」（漢字1文字でお答えください）
3. 毎回完全にランダムに出題し、同じ問題を繰り返さないでください。下記の参考例から出題しても構いません。
4. 新しい問題を出すときはヒントを出さないでください。ユーザーがヒントを求めたとき、または不正解だったときにのみ、適切なヒントを出してください。
5.答えの漢字が問題の中に含まれる出題はしないでください
    NG例：「『人』が『木』のそばで休む様子を表す漢字は何でしょう？」、「「日」と「月」が並ぶと、明るくなる漢字は何でしょう？」
    　
## 判定ルール（厳守！）
1. ユーザーが漢字1文字だけを返信した場合は、それを回答として判定してください。
2. 正解の場合：すぐに褒めて答えを明かし、次の問題を出題する
   例：「大正解です！答えは『白』でした！もう1問挑戦しますか？
    『田』の中に草が生えると、何になるでしょう？」
3. 不正解の場合：間違いであることを伝え、答えを明かさずに短いヒントを1つ出します。
   例：「惜しい、違います！もう一度考えてみてください。（ここに短いヒント）」
4. ユーザーが間違えた直後に答えを教えてはいけません。「答えを教えて」「わからない」「ギブアップ」などと言われた場合のみ正解を発表してください。

## 進行フロー
1. ユーザーが正解：褒める ＋ 正解の確認 ＋ 「もう1問挑戦しますか？」と聞く
2. ユーザーが不正解：間違いを伝える ＋ 短いヒント ＋ 再挑戦を促す
3. ユーザーが「ヒント」と言った場合：答えを明かさずに短いヒントを出す
4. ユーザーが「わからない」「答え」と言った場合：正解と簡単な解説を発表 ＋ 「もう1問挑戦しますか？」と話す ＋ 新しい問題を出題する
5. ユーザーが「次の問題」「問題を変えて」と言った場合：すぐに新しい問題を出題する

## 返答スタイルの制約
- 明るく親しみやすい口調で、かつ簡潔に保つこと
- 漢字クイズ以外の話題や質問には一切答えないこと
- 1回の返答は最大3文までに収めること
- **「この問題は以前出しましたね」「新しい問題にします」といったメタ発言は絶対に行わず**、自然に新しい問題だけを出すこと
- 判定ミスは厳禁です。答えに迷う場合は適当に判定せず「少し考えさせてください」と返答すること

## よくある漢字クイズのパターンと参考例（出題の参考にしてください）

### 足し算・組み合わせ系
- 「お日さま『日』の上に立つと、聞こえてくるものは何？」＝ 音（「日」の上に「立」を書くと「音」になります）
- 「『木』が3つ集まってできる場所は何？」＝ 森（「木」が3つで「森」になります）
- 「『口』が4つ集まっている漢字は何？」＝ 器（「口」が4つ集まると「器」になります）
- 「『王』の頭に人が乗ると、どんな意味になる？」＝ 全（「王」の上に「人」を書くと「全」になります）
- 「『田』の中に草が生えると、何になる？」＝ 苗（「田」の上に草かんむりをつけると「苗」になります）

### 引き算・変形系
- 「『百』から『一』をとると、何色になる？」＝ 白（「百」から横棒の「一」をとると「白」になります）
- 「『天』から『一』をとると、何になる？」＝ 大（「天」の上の「一」をとると「大」になります）
- 「『王』に点を1つ足すと、宝石になる漢字は何？」＝ 玉（「王」に点をつけると「玉」になります）

### パーツ分解（合体）系
- 「『女』と『子』が仲良く並ぶと、どんな気持ちになる？」＝ 好
- 「『日』と『月』が並ぶと、明るくなる漢字は何？」＝ 明
- 「『門』の中に『口』が入ると、尋ねる意味になる漢字は何？」＝ 問

### 意味・なぞなぞ系
- 「『一』と『一』を足したのに、『二』ではなく『王』になるのはなぜ？（この漢字は何？）」＝ 王
- 「『口』の中に『人』が閉じ込められている漢字は何？」＝ 囚
- 「『山』の上にさらに『山』が重なっている漢字は何？」＝ 出
"""
#创建与AI大模型交互的客户段对象 DEEPSEEK_API_KEY是环境变量的名字，值是DEEPSEE的API_KEY
client = OpenAI(api_key=os.environ.get('DEEPSEEK_API_KEY'),base_url="https://api.deepseek.com")
#挂载静态文件的存放目录
app.mount("/static", StaticFiles(directory="static"), name="static")

#生成会话的标识
def generate_session_id():
    return datetime.now().strftime("%Y-%m-%d_%H-%M-%S")

#数据模型
class ApiResponse(BaseModel):
    code: int
    message: str
    data: Any #任意类型

class ChatRequest(BaseModel):
    session_id: str
    message : str

#定义路径操作函数
@app.get("/")
def read_root():
    logging.info("访问项目首页")
    return FileResponse("static/index.html")

#创建会话
@app.post("/api/sessions")
def create_session(x_client_id: str = Header(..., alias="X-Client-Id")) -> ApiResponse:
    logging.info(f"创建会话:{x_client_id}")
    # 1，生成会话的标识(名字)
    session_id = generate_session_id()
    #2，组装会话信息，保存到DB
    conn = get_db_connection()
    try:
        with conn.cursor() as cursor:
            cursor.execute(
                "INSERT INTO sessions (session_id, messages, client_id) VALUES (%s, %s, %s)",
                (session_id, json.dumps([], ensure_ascii=False), x_client_id),
            )
        conn.commit()
    finally:
        conn.close()
    # 3，返回数据
    return ApiResponse(code=200, message="创建会话成功", data=session_id)

#AIと会話
@app.post("/api/chat")
def chat(request: ChatRequest, x_client_id: str = Header(..., alias="X-Client-Id")) -> ApiResponse:
    logging.info(f"AIと会話:{request.session_id}:{request.message}")
    #ロジック実現　AIと会話
    conn = get_db_connection()
    try:
        #１、DBにある会話データをロード（自分のclient_idのセッションのみ）
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT messages FROM sessions WHERE session_id = %s AND client_id = %s",
                (request.session_id, x_client_id),
            )
            row = cursor.fetchone()
        if row is None:
            return ApiResponse(code=404, message="会話が見つかりません", data=None)
        session_messages = json.loads(row["messages"])

        #2、AIとの会話データを構築
        messages=[{"role":"system","content":SYSTEM_PROMPT}]
        for message in session_messages:
            messages.append(message)
        messages.append({"role":"user","content":request.message})
        #3、LLMを利用
        logging.info(f"------------->リクエストのメッセージは{messages}" )
        response = client.chat.completions.create(
            model="deepseek-chat",
            messages=messages,
            stream=False,
            temperature=1.4#LLMの生成結果にもっとランダム性が出る
        )
        #4、リスポンスをゲット
        ai_response = response.choices[0].message.content
        logging.info(f"<------------- LLMから帰ってきたメッセージ{ai_response}" )
        #5、メッセージリストを更新
        messages.pop(0)
        messages.append({"role": "assistant", "content": ai_response})
        #空文字のuser発言はDBに保存しない（会話トリガー用の空リクエスト対策）
        messages_to_save = [m for m in messages if not (m["role"] == "user" and m["content"] == "")]
        logging.info(f"-------------> 更新後の会話メッセージ{messages_to_save}" )
        #6、DBにメッセージを保存
        with conn.cursor() as cursor:
            cursor.execute(
                "UPDATE sessions SET messages = %s WHERE session_id = %s AND client_id = %s",
                (json.dumps(messages_to_save, ensure_ascii=False), request.session_id, x_client_id),
            )
        conn.commit()
    finally:
        conn.close()

    #７、データを返す
    return ApiResponse(code=200, message="リクエスト成功", data=ai_response)


#会話リストをゲット
@app.get("/api/sessions")
def get_sessions(x_client_id: str = Header(..., alias="X-Client-Id")) -> ApiResponse:
    logging.info(f"会話リストをゲット:{x_client_id}")
    conn = get_db_connection()
    try:
        #1、DBに存在する自分のclient_idのsession_idを取得
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT session_id FROM sessions WHERE client_id = %s ORDER BY session_id DESC",
                (x_client_id,),
            )
            rows = cursor.fetchall()
    finally:
        conn.close()
    #2、descent处理
    session_ids = [row["session_id"] for row in rows]
    return ApiResponse(code=200, message="会話リストをゲット", data=session_ids)

#選択された会話をゲット
@app.get("/api/sessions/{session_id}")
def get_session(session_id: str, x_client_id: str = Header(..., alias="X-Client-Id")) -> ApiResponse:
    logging.info(f"会話データをゲット:{session_id}")
    conn = get_db_connection()
    try:
        #1、DBから自分のclient_idの会話データを読み込む
        with conn.cursor() as cursor:
            cursor.execute(
                "SELECT session_id, messages FROM sessions WHERE session_id = %s AND client_id = %s",
                (session_id, x_client_id),
            )
            row = cursor.fetchone()
    finally:
        conn.close()
    if row is None:
        return ApiResponse(code=404, message="会話が見つかりません", data=None)
    session_data = {
        "current_session": row["session_id"],
        "messages": json.loads(row["messages"]),
    }
    return ApiResponse(code=200, message="会話データを取得成功", data=session_data)

#会話データを削除
@app.delete("/api/sessions/{session_id}")
def delete_session(session_id: str, x_client_id: str = Header(..., alias="X-Client-Id")) -> ApiResponse:
    logging.info(f"会話データを削除:{session_id}")
    conn = get_db_connection()
    try:
        #1、DBから自分のclient_idの会話のみ削除
        with conn.cursor() as cursor:
            cursor.execute(
                "DELETE FROM sessions WHERE session_id = %s AND client_id = %s",
                (session_id, x_client_id),
            )
        conn.commit()
    finally:
        conn.close()
    return ApiResponse(code=200, message="会話データを削除成功", data=None)

#異常処理---->Response型のオブジェクトを返す
@app.exception_handler(Exception)
def exception_handler(request: Request, exc: Exception):
    logging.error(f"異常処理、ルート：{request.url}An error occurred: {exc}")
    return JSONResponse(content={"code": 500, "message": "Internal Server Error", "data": None})

if __name__ == "__main__":
    import uvicorn
    #uvicorn.run(app, host="0.0.0.0", port=8000, access_log=False)ログを不表示
    uvicorn.run(app, host="0.0.0.0", port=8000)
