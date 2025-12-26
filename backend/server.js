/**
 * ONE-TO-ONE SOCKET CHAT APP (SINGLE FILE BACKEND)
 * Tech: Node.js, Express, MongoDB, Socket.IO, JWT
 */

require("dotenv").config();
const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");

/* =======================
   BASIC SETUP
======================= */
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" }
});

app.use(cors());
app.use(express.json());

/* =======================
   ENV
======================= */
const PORT = process.env.PORT || 5000;
const MONGO_URI =
    process.env.MONGO_URI || "mongodb+srv://33researchlabs:TWeggvgzWpAbzctV@cluster0.arqalzg.mongodb.net/socket";
const JWT_SECRET = process.env.JWT_SECRET || "supersecret";

/* =======================
   DB CONNECT
======================= */
mongoose
    .connect(MONGO_URI)
    .then(() => console.log("✅ MongoDB Connected"))
    .catch((err) => {
        console.error("❌ MongoDB Error", err);
        process.exit(1);
    });

/* =======================
   MODELS
======================= */
const UserSchema = new mongoose.Schema(
    {
        name: String,
        email: { type: String, unique: true },
        password: String,
        isOnline: { type: Boolean, default: false }
    },
    { timestamps: true }
);

const ChatSchema = new mongoose.Schema(
    {
        participants: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
        lastMessage: { type: mongoose.Schema.Types.ObjectId, ref: "Message" }
    },
    { timestamps: true }
);

const MessageSchema = new mongoose.Schema(
    {
        chatId: { type: mongoose.Schema.Types.ObjectId, ref: "Chat" },
        senderId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        receiverId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        message: String,
        status: {
            type: String,
            enum: ["sent", "delivered", "seen"],
            default: "sent"
        }
    },
    { timestamps: true }
);

const User = mongoose.model("User", UserSchema);
const Chat = mongoose.model("Chat", ChatSchema);
const Message = mongoose.model("Message", MessageSchema);

/* =======================
   AUTH MIDDLEWARE
======================= */
const auth = (req, res, next) => {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ message: "Unauthorized" });

    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch {
        res.status(401).json({ message: "Invalid token" });
    }
};

/* =======================
   AUTH ROUTES
======================= */
app.post("/api/auth/register", async (req, res) => {
    try {
        const { name, email, password } = req.body;

        const hashed = await bcrypt.hash(password, 10);
        const user = await User.create({
            name,
            email,
            password: hashed
        });

        res.json({ success: true, user });
    } catch (e) {
        res.status(400).json({ message: e.message });
    }
});

app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });

    const match = await bcrypt.compare(password, user.password);
    if (!match)
        return res.status(400).json({ message: "Invalid credentials" });

    const token = jwt.sign({ id: user._id }, JWT_SECRET);
    res.json({ token, user });
});

/* =======================
   CHAT ROUTES
======================= */
app.post("/api/chats/start", auth, async (req, res) => {
    const { userId } = req.body;

    let chat = await Chat.findOne({
        participants: { $all: [req.user.id, userId] }
    });

    if (!chat) {
        chat = await Chat.create({
            participants: [req.user.id, userId]
        });
    }

    res.json(chat);
});
app.get("/api/users/search", auth, async (req, res) => {
    try {
        const { name } = req.query;

        if (!name || !name.trim()) {
            return res.json([]);
        }

        const users = await User.find({
            name: { $regex: name, $options: "i" },
            _id: { $ne: req.user.id } // exclude logged-in user
        })
            .select("_id name email isOnline")
            .limit(10);

        res.json(users);
    } catch (err) {
        console.error("User search error:", err);
        res.status(500).json({ message: "Failed to search users" });
    }
});
app.get("/api/messages/:chatId", auth, async (req, res) => {
    const messages = await Message.find({ chatId: req.params.chatId });
    res.json(messages);
});

app.post("/api/messages/send", auth, async (req, res) => {
    const { chatId, receiverId, message } = req.body;

    const msg = await Message.create({
        chatId,
        senderId: req.user.id,
        receiverId,
        message
    });

    await Chat.findByIdAndUpdate(chatId, { lastMessage: msg._id });
    res.json(msg);
});

/* =======================
   SOCKET.IO
======================= */
io.on("connection", (socket) => {
    console.log("🟢 Socket connected:", socket.id);

    socket.on("join_chat", (chatId) => {
        socket.join(chatId);
    });

    socket.on("send_message", async (data) => {
        const msg = await Message.create(data);
        io.to(data.chatId).emit("receive_message", msg);
    });

    socket.on("typing", (chatId) => {
        socket.to(chatId).emit("typing");
    });

    socket.on("stop_typing", (chatId) => {
        socket.to(chatId).emit("stop_typing");
    });

    socket.on("disconnect", () => {
        console.log("🔴 Socket disconnected");
    });
});

/* =======================
   START SERVER
======================= */
server.listen(PORT, () => {
    console.log(`🚀 Server running on http://localhost:${PORT}`);
});
